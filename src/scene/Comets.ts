/**
 * Comets.ts — Efectos cometarios: coma + cola iónica + cola de polvo.
 *
 * Render 100% por pipeline clásico de NodeMaterial (map con degradado de
 * ALFA en canvas + material.opacity escalar + AdditiveBlending): sin nodos
 * por-fragmento (alphaNode/colorNode) que MeshBasicNodeMaterial no garantiza
 * entre backends, y sin point-sprites (gl_PointCoord no existe en WGSL).
 *
 *  - Cola iónica: envoltura cónica tenue + NÚCLEO interior brillante y fino,
 *    orientadas EXACTAMENTE anti-solar (viento solar: azul-cian).
 *  - Cola de polvo: 3 cintas (ribbons) curvadas hacia atrás de la
 *    trayectoria, billboardadas a cámara — abanico dorado con grosor.
 *  - Coma: doble sprite aditivo que crece con la actividad de sublimación.
 *  - Capa volumétrica: campos de "puffs" (quads instanciados billboard a
 *    cámara, brillo animado por instancia) sobre ambas colas — bordes
 *    difusos y parallax real en macro, sin point-sprites ni alphaNode.
 *
 * La actividad crece al acercarse al Sol (~línea de hielo 4,5 UA); las
 * longitudes usan la MISMA transformación de distancias que los planetas.
 */
import * as THREE from 'three/webgpu';
import { glowTexture } from './textures';
import { distanceTransform, type ScaleSnapshot } from '../core/scales';

/** Parámetros visuales por cometa. */
export interface CometFXOptions {
  colorIon: number;
  colorDust: number;
  /** Multiplicador de actividad (cometas grandes lucen más) */
  boost?: number;
}

/** Textura con fundido a lo largo (v=0 cabeza → v=1 punta) + estrías suaves. */
function tailTexture(streaky: boolean, w = 64, h = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const p1 = Math.random() * 10,
    p2 = Math.random() * 10,
    p3 = Math.random() * 10;
  for (let x = 0; x < w; x++) {
    const u = x / w;
    // variación transversal (rayos/estrías suaves)
    const colNoise = streaky
      ? 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(u * 31 + p1) * Math.cos(u * 13 + p2))
      : 0.8 + 0.2 * (0.5 + 0.5 * Math.sin(u * 23 + p3));
    for (let y = 0; y < h; y++) {
      const v = y / h;
      // brillo en la cabeza, fundido hacia la punta; arranque suave junto al coma
      const lenFade = Math.pow(1 - v, 1.35) * Math.min(1, v * 6 + 0.3);
      // bordes transversales suaves (solo cintas)
      const edge = streaky ? 1 : Math.pow(Math.sin(Math.PI * u), 2.0);
      const a = Math.min(1, colNoise * lenFade * edge) * 255;
      const i = (y * w + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false; // canvas y=0 → v=0 (cabeza)
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter; // sin mips: evita banding en ángulo
  return tex;
}

/** Toggle global de la capa volumétrica (QA / dispositivos lentos). */
let volumetryEnabled = true;
export function setCometVolumetry(on: boolean): void {
  volumetryEnabled = on;
}

/** Partículas por campo: ion (denso, fino) y polvo (ancho, tenue). */
const ION_PUFFS = 170;
const DUST_PUFFS = 140;

/** Textura "puff" radial compartida: caída gaussiana desde el centro, sin borde duro. */
let sharedPuffTex: THREE.CanvasTexture | null = null;
function puffTexture(size = 64): THREE.CanvasTexture {
  if (sharedPuffTex) return sharedPuffTex;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r = Math.hypot(dx, dy) * 2;
      const a = Math.exp(-r * r * 2.1) * Math.max(0, 1 - r * 0.8);
      const i = (y * size + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = a * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  sharedPuffTex = tex;
  return tex;
}

interface PuffSeed {
  /** posición longitudinal fija (0 cabeza → 1 punta), densa hacia la cabeza */
  t: number;
  /** ángulo radial inicial alrededor del eje */
  ang: number;
  /** factor de radio (0 = sobre el eje) */
  rad: number;
  /** fase del parpadeo (ruido animado por partícula) */
  phase: number;
  /** velocidad del parpadeo */
  rate: number;
  /** factor de tamaño */
  sizeK: number;
}

/**
 * Campo de partículas volumétricas: quads instanciados (PlaneGeometry)
 * billboardados a cámara desde CPU, con brillo animado por instancia
 * (instanceColor). Da volumen y parallax sin point-sprites (gl_PointCoord
 * no existe en WGSL) y sin nodos por-fragmento frágiles entre backends.
 */
class TailPuffs {
  readonly mesh: THREE.InstancedMesh;
  private readonly seeds: PuffSeed[] = [];
  private readonly mat4 = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly zAxis = new THREE.Vector3();

  constructor(
    count: number,
    color: number,
    tex: THREE.Texture,
    /** elongación del quad a lo largo de la dirección de flujo proyectada */
    private readonly elong: number
  ) {
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicNodeMaterial({
      color,
      map: tex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < count; i++) this.mesh.setColorAt(i, white);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < count; i++) {
      this.seeds.push({
        t: Math.pow(Math.random(), 0.78),
        ang: Math.random() * Math.PI * 2,
        rad: Math.pow(Math.random(), 0.6),
        phase: Math.random() * Math.PI * 2,
        rate: 0.35 + Math.random() * 0.9,
        sizeK: 0.55 + Math.random() * 0.75
      });
    }
    this.mesh.visible = false;
  }

  /**
   * Recoloca el campo para el frame actual.
   * @param axis    dirección de flujo unitaria (ion: anti-solar; polvo: mezcla)
   * @param curveV  curvatura de la trayectoria (polvo) o null (ion recto)
   * @param perp1   eje transversal 1 (dispersión radial)
   * @param perp2   eje transversal 2
   * @param spread  radio máximo de dispersión (unidades de escena)
   * @param size    ancho base del quad
   * @param len     longitud de escena de la cola
   * @param fadePow decaimiento del brillo a lo largo de t
   * @param viewDir dirección cometa→cámara (billboard)
   */
  update(
    axis: THREE.Vector3,
    curveV: THREE.Vector3 | null,
    perp1: THREE.Vector3,
    perp2: THREE.Vector3,
    spread: number,
    size: number,
    len: number,
    fadePow: number,
    viewDir: THREE.Vector3,
    timeSec: number
  ): void {
    const mesh = this.mesh;
    const n = this.seeds.length;
    if (!volumetryEnabled || len <= 0.001) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;

    // eje longitudinal proyectado al plano de cámara → "up" del billboard
    this.up.copy(axis).addScaledVector(viewDir, -axis.dot(viewDir));
    if (this.up.lengthSq() < 1e-4) {
      this.up.set(0, 1, 0).addScaledVector(viewDir, -viewDir.y);
      if (this.up.lengthSq() < 1e-4) this.up.set(1, 0, 0);
    }
    this.up.normalize();
    this.side.copy(viewDir).cross(this.up).normalize();
    this.zAxis.copy(this.up).cross(this.side).normalize();

    const colors = mesh.instanceColor!.array as Float32Array;
    const curve = len * 0.75;
    for (let i = 0; i < n; i++) {
      const s = this.seeds[i];
      // deriva lenta alrededor del eje: la nube respira en 3D
      const ang = s.ang + timeSec * (0.06 + 0.12 * s.rate);
      const rr = s.rad * spread * (0.3 + 0.7 * s.t);

      this.pos.copy(axis).multiplyScalar(s.t * len);
      if (curveV) this.pos.addScaledVector(curveV, curve * s.t * s.t);
      this.pos.addScaledVector(perp1, Math.cos(ang) * rr);
      this.pos.addScaledVector(perp2, Math.sin(ang) * rr);

      // ruido animado por partícula (dos frecuencias → sin pulso colectivo)
      const flick =
        0.68 +
        0.32 * Math.sin(timeSec * s.rate * 2.3 + s.phase) *
          Math.cos(timeSec * s.rate * 0.6 + s.phase * 1.7);
      const fade = Math.pow(1 - s.t, fadePow) * Math.min(1, s.t * 5 + 0.25);
      const sSize = size * s.sizeK * (0.75 + 0.45 * flick) * (0.55 + 0.95 * s.t);
      const sx = sSize;
      const sy = sSize * this.elong;

      // billboard: X = side, Y = up (elongado), Z = normal a cámara
      this.mat4.set(
        this.side.x * sx, this.up.x * sy, this.zAxis.x, this.pos.x,
        this.side.y * sx, this.up.y * sy, this.zAxis.y, this.pos.y,
        this.side.z * sx, this.up.z * sy, this.zAxis.z, this.pos.z,
        0, 0, 0, 1
      );
      mesh.setMatrixAt(i, this.mat4);

      // brillo por instancia (multiplica color del material): decae + parpadea
      const b = Math.max(0, fade * flick);
      colors[i * 3] = b;
      colors[i * 3 + 1] = b;
      colors[i * 3 + 2] = b;
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

const DUST_SEG = 24;

function additiveTailMat(color: number, tex: THREE.Texture): THREE.MeshBasicNodeMaterial {
  return new THREE.MeshBasicNodeMaterial({
    color,
    map: tex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
}

export class CometFX {
  readonly coma: THREE.Sprite;
  readonly comaCore: THREE.Sprite;
  readonly ionBeam: THREE.Mesh;
  readonly ionBeamCore: THREE.Mesh;
  readonly dustRibbon: THREE.Mesh;
  readonly dustRibbon2: THREE.Mesh;
  readonly dustRibbon3: THREE.Mesh;
  readonly ionPuffs: TailPuffs;
  readonly dustPuffs: TailPuffs;
  private readonly dustPos: THREE.BufferAttribute;
  private readonly dustPos2: THREE.BufferAttribute;
  private readonly dustPos3: THREE.BufferAttribute;
  private readonly boost: number;
  private readonly phase = Math.random() * Math.PI * 2;
  private readonly yAxis = new THREE.Vector3(0, 1, 0);
  private readonly tmp = new THREE.Vector3();
  private readonly p1 = new THREE.Vector3();
  private readonly p2 = new THREE.Vector3();
  private readonly curveV = new THREE.Vector3();
  private readonly dustDirV = new THREE.Vector3();
  private readonly viewDir = new THREE.Vector3();
  private readonly ionPerp1 = new THREE.Vector3();
  private readonly ionPerp2 = new THREE.Vector3();
  private readonly dustPerp1 = new THREE.Vector3();
  private readonly dustPerp2 = new THREE.Vector3();

  constructor(opts: CometFXOptions) {
    this.boost = opts.boost ?? 1;

    // Haz iónico: envoltura + núcleo brillante
    const beamTex = tailTexture(true);
    this.ionBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 1, 1, 20, 1, true),
      additiveTailMat(opts.colorIon, beamTex)
    );
    this.ionBeamCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.45, 1, 14, 1, true),
      additiveTailMat(opts.colorIon, beamTex)
    );
    for (const m of [this.ionBeam, this.ionBeamCore]) {
      m.frustumCulled = false;
      m.visible = false;
    }

    // Cintas de polvo (3 capas) — geometría de strip dinámico compartida en forma
    const dustTex = tailTexture(false, 128, 256);
    const mkRibbon = (): [THREE.Mesh, THREE.BufferAttribute] => {
      const nVerts = (DUST_SEG + 1) * 2;
      const geo = new THREE.BufferGeometry();
      const pos = new THREE.BufferAttribute(new Float32Array(nVerts * 3), 3);
      pos.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', pos);
      const uvs = new Float32Array(nVerts * 2);
      for (let i = 0; i <= DUST_SEG; i++) {
        const t = i / DUST_SEG;
        uvs[(i * 2) * 2] = 0;
        uvs[(i * 2) * 2 + 1] = t;
        uvs[(i * 2 + 1) * 2] = 1;
        uvs[(i * 2 + 1) * 2 + 1] = t;
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      const idx: number[] = [];
      for (let i = 0; i < DUST_SEG; i++) {
        const a = i * 2,
          b = i * 2 + 1,
          c = i * 2 + 2,
          d = i * 2 + 3;
        idx.push(a, b, c, b, d, c);
      }
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, additiveTailMat(opts.colorDust, dustTex));
      mesh.frustumCulled = false;
      mesh.visible = false;
      return [mesh, pos];
    };
    [this.dustRibbon, this.dustPos] = mkRibbon();
    [this.dustRibbon2, this.dustPos2] = mkRibbon();
    [this.dustRibbon3, this.dustPos3] = mkRibbon();

    // Capa volumétrica: puffs instanciados (ion: fino y elongado; polvo: ancho)
    const puffTex = puffTexture();
    this.ionPuffs = new TailPuffs(ION_PUFFS, opts.colorIon, puffTex, 2.0);
    this.dustPuffs = new TailPuffs(DUST_PUFFS, opts.colorDust, puffTex, 1.45);

    // Coma doble capa
    const comaMat = new THREE.SpriteNodeMaterial({
      map: glowTexture('rgba(206,236,255,0.55)', 'rgba(120,180,255,0)'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this.coma = new THREE.Sprite(comaMat);
    this.coma.scale.setScalar(0.05);

    const comaCoreMat = new THREE.SpriteNodeMaterial({
      map: glowTexture('rgba(235,248,255,0.85)', 'rgba(160,210,255,0)'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this.comaCore = new THREE.Sprite(comaCoreMat);
    this.comaCore.scale.setScalar(0.03);
  }

  /** Adjunta todos los efectos al grupo del cometa (local == mundo: el grupo solo se traslada). */
  attach(group: THREE.Group) {
    group.add(
      this.coma, this.comaCore, this.ionBeam, this.ionBeamCore,
      this.dustRibbon, this.dustRibbon2, this.dustRibbon3,
      this.ionPuffs.mesh, this.dustPuffs.mesh
    );
  }

  setVisible(v: boolean) {
    this.coma.visible = v;
    this.comaCore.visible = v;
    this.ionBeam.visible = v;
    this.ionBeamCore.visible = v;
    this.dustRibbon.visible = v;
    this.dustRibbon2.visible = v;
    this.dustRibbon3.visible = v;
    this.ionPuffs.mesh.visible = v;
    this.dustPuffs.mesh.visible = v;
  }

  /**
   * @param cameraRelPos  posición de la cámara RELATIVA al cometa (para billboard del polvo)
   * @param antiSolar     dirección unitaria Sol→cometa (la cola apunta así)
   * @param velocity      dirección unitaria de movimiento en escena
   * @param rAU           distancia heliocéntrica física real (UA)
   * @param timeSec       tiempo real transcurrido (respiración de las colas)
   */
  update(
    cameraRelPos: THREE.Vector3,
    antiSolar: THREE.Vector3,
    velocity: THREE.Vector3,
    rAU: number,
    s: ScaleSnapshot,
    timeSec: number
  ) {
    const act = Math.min(Math.pow(4.5 / Math.max(rAU, 0.05), 1.6) / 4.5, 1);
    const breathe = 0.9 + 0.1 * Math.sin(timeSec * 1.7 + this.phase);

    const tailAU = 0.9 * act * this.boost;
    const lenScene = Math.max(
      distanceTransform(rAU + tailAU, s) - distanceTransform(rAU, s),
      0
    );
    const showTails = act > 0.02 && lenScene > 0.001;

    const ionDir = this.tmp.copy(antiSolar).normalize();

    // --- Haz iónico: envoltura tenue + núcleo brillante ---
    this.ionBeam.visible = showTails;
    this.ionBeamCore.visible = showTails;
    if (showTails) {
      this.ionBeam.quaternion.setFromUnitVectors(this.yAxis, ionDir);
      this.ionBeam.position.copy(ionDir).multiplyScalar(lenScene * 0.5);
      const rHead = 0.032 * lenScene + 0.015;
      this.ionBeam.scale.set(rHead, lenScene, rHead);
      (this.ionBeam.material as THREE.MeshBasicNodeMaterial).opacity =
        Math.min(0.55, act * 0.7) * breathe;

      this.ionBeamCore.quaternion.copy(this.ionBeam.quaternion);
      this.ionBeamCore.position.copy(ionDir).multiplyScalar(lenScene * 0.46);
      const rCore = rHead * 0.42;
      this.ionBeamCore.scale.set(rCore, lenScene * 0.92, rCore);
      (this.ionBeamCore.material as THREE.MeshBasicNodeMaterial).opacity =
        Math.min(0.95, act * 1.15) * breathe;
    }

    // --- Abanico de polvo: 3 cintas curvadas y billboardadas ---
    for (const m of [this.dustRibbon, this.dustRibbon2, this.dustRibbon3]) m.visible = showTails;
    if (showTails) {
      const len = lenScene * 0.82;
      this.curveV.copy(velocity).multiplyScalar(-0.6);
      const dustDir = this.dustDirV.copy(ionDir).addScaledVector(velocity, -0.72).normalize();
      const perp = this.p2.copy(cameraRelPos).cross(dustDir);
      if (perp.lengthSq() < 1e-6) perp.set(0, 1, 0).cross(dustDir);
      perp.normalize();

      const cA = Math.cos(0.45),
        sA = Math.sin(0.45);
      const crX = dustDir.y * perp.z - dustDir.z * perp.y;
      const crY = dustDir.z * perp.x - dustDir.x * perp.z;
      const crZ = dustDir.x * perp.y - dustDir.y * perp.x;

      const arrs = [
        this.dustPos.array as Float32Array,
        this.dustPos2.array as Float32Array,
        this.dustPos3.array as Float32Array
      ];
      // ejes y anchos por capa: central, +26° estrecha, −26° ancha y tenue
      const axes = [
        [perp.x, perp.y, perp.z],
        [perp.x * cA + crX * sA, perp.y * cA + crY * sA, perp.z * cA + crZ * sA],
        [perp.x * cA - crX * sA, perp.y * cA - crY * sA, perp.z * cA - crZ * sA]
      ];
      const widths = [1, 0.85, 1.3];

      for (let li = 0; li < 3; li++) {
        const [ax, ay, az] = axes[li];
        const wf = widths[li];
        const arr = arrs[li];
        for (let i = 0; i <= DUST_SEG; i++) {
          const t = i / DUST_SEG;
          const px = dustDir.x * (t * len) + this.curveV.x * (t * t * len * 0.75);
          const py = dustDir.y * (t * len) + this.curveV.y * (t * t * len * 0.75);
          const pz = dustDir.z * (t * len) + this.curveV.z * (t * t * len * 0.75);
          const halfW = (0.05 + 0.75 * t) * len * 0.11 * wf * breathe;
          const o = i * 6;
          arr[o] = px + ax * halfW;
          arr[o + 1] = py + ay * halfW;
          arr[o + 2] = pz + az * halfW;
          arr[o + 3] = px - ax * halfW;
          arr[o + 4] = py - ay * halfW;
          arr[o + 5] = pz - az * halfW;
        }
      }
      this.dustPos.needsUpdate = true;
      this.dustPos2.needsUpdate = true;
      this.dustPos3.needsUpdate = true;
      (this.dustRibbon.material as THREE.MeshBasicNodeMaterial).opacity = Math.min(0.6, act * 0.85) * breathe;
      (this.dustRibbon2.material as THREE.MeshBasicNodeMaterial).opacity = Math.min(0.42, act * 0.6) * breathe;
      (this.dustRibbon3.material as THREE.MeshBasicNodeMaterial).opacity = Math.min(0.28, act * 0.38) * breathe;
    }

    // --- Capa volumétrica: puffs instanciados billboard a cámara ---
    if (showTails) {
      const viewDir = this.viewDir.copy(cameraRelPos);
      if (viewDir.lengthSq() > 1e-12) viewDir.normalize();
      else viewDir.set(0, 0, 1);
      const dustLen = lenScene * 0.82;

      // puffs iónicos: eje anti-solar recto, pluma que se ensancha hacia fuera
      (this.ionPuffs.mesh.material as THREE.MeshBasicNodeMaterial).opacity =
        Math.min(0.6, act * 0.78) * breathe;
      this.basisPerp(ionDir, this.ionPerp1, this.ionPerp2);
      this.ionPuffs.update(
        ionDir, null, this.ionPerp1, this.ionPerp2,
        lenScene * 0.075, lenScene * 0.042, lenScene, 1.0, viewDir, timeSec
      );

      // puffs de polvo: sobre la MISMA curva de las cintas, más anchos y lentos
      (this.dustPuffs.mesh.material as THREE.MeshBasicNodeMaterial).opacity =
        Math.min(0.7, act * 0.9) * breathe;
      this.basisPerp(this.dustDirV, this.dustPerp1, this.dustPerp2);
      this.dustPuffs.update(
        this.dustDirV, this.curveV, this.dustPerp1, this.dustPerp2,
        dustLen * 0.11, dustLen * 0.062, dustLen, 1.15, viewDir, timeSec * 0.7
      );
    } else {
      this.ionPuffs.mesh.visible = false;
      this.dustPuffs.mesh.visible = false;
    }

    // Coma: crece con la actividad; nunca desaparece del todo
    const comaScale = (0.06 + 0.62 * act) * s.distanceScale;
    this.coma.scale.setScalar(Math.max(comaScale, 0.05));
    (this.coma.material as THREE.SpriteNodeMaterial).opacity = 0.22 + 0.68 * Math.min(act, 1);
    this.comaCore.scale.setScalar(Math.max(comaScale * 0.42, 0.03));
    (this.comaCore.material as THREE.SpriteNodeMaterial).opacity =
      (0.15 + 0.75 * Math.min(act, 1)) * breathe;
  }

  /** Base transversal estable (⟂ dir) para dispersar puffs alrededor del eje. */
  private basisPerp(dir: THREE.Vector3, out1: THREE.Vector3, out2: THREE.Vector3) {
    out1.set(0, 1, 0).cross(dir);
    if (out1.lengthSq() < 1e-6) out1.set(1, 0, 0).cross(dir);
    out1.normalize();
    out2.copy(dir).cross(out1).normalize();
  }

  dispose() {
    this.ionBeam.geometry.dispose();
    this.ionBeamCore.geometry.dispose();
    this.dustRibbon.geometry.dispose();
    this.dustRibbon2.geometry.dispose();
    this.dustRibbon3.geometry.dispose();
    this.ionPuffs.dispose();
    this.dustPuffs.dispose();
  }
}
