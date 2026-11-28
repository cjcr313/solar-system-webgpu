# Changelog

Todos los cambios notables de este proyecto se documentan aquí.
El formato se basa en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/)
y el versionado sigue [SemVer](https://semver.org/lang/es/).

## [1.7.0] — 2026-11-28

### Added
- **Volumetría de colas de cometas** (ROADMAP #1): capa de partículas con
  quads instanciados (PlaneGeometry billboardados a cámara desde CPU) sobre
  las colas iónica y de polvo — 170 puffs iónicos elongados + 140 de polvo
  por cometa, con textura gaussiana sin borde duro, dispersión cónica que se
  ensancha desde el núcleo y ruido animado por instancia (instanceColor con
  parpadeo de dos frecuencias y deriva angular lenta). Bordes difusos y
  parallax real en macro, sin point-sprites (gl_PointCoord no existe en WGSL)
  y sin nodos por-fragmento frágiles entre backends.
- Verificación por análisis de píxeles con A/B determinista (OFF capturado
  exactamente un período del "breathe" después del ON): +70 484 px de glow
  aditivo, 0 px de resta (haces en la misma fase), picos sin saturar
  (242/255) y perfiles longitudinales suaves (ion 241→39, polvo 177→45).
  60 fps en WebGPU real con la capa activa.
- QA E2E `tools/qa/comets-volumetry.mjs` + analizador de píxeles
  `tools/qa/analyze_volumetry.py` (veredicto numérico, no por visión).
- Hook `window.__solarVolumetry(on/off)` para QA y dispositivos lentos.

### Fixed
- Flake intermitente del QA full (checks 7/7c, ~1 de cada 3 corridas): la
  fecha se leía ANTES de pausar (carrera en el límite de día) y el click
  programático podía perderse. Ahora se pausa primero, se verifica vía clase
  `.active` con reintento. 3/3 corridas 20/20 tras el blindaje.
- CHANGELOG y ROADMAP retro-documentados con v1.6.0/v1.6.1, que habían
  quedado sin registrar.

## [1.6.1] — 2026-11-21

(retro-documentado) Corte interior octante 3D volumétrico, flujo guiado de
capas y blindaje de arranque ante fallos de backend.

## [1.6.0] — 2026-11-21

(retro-documentado) Rigor científico, correcciones gráficas/UX, capas
educativas del corte interior, date-picker de viaje temporal y responsive
móvil.

## [1.5.2] — 2026-11-21

### Fixed
- **El corte interior ya no queda "pegado" abierto**: ahora es modal a la
  inspección — se cierra solo al seleccionar otro cuerpo (chip, etiqueta o
  clic), al cerrar el panel de detalles (✕) y al hacer clic al vacío.  Re-seleccionar el mismo cuerpo lo mantiene abierto (comportamiento esperado).
  Antes, el planeta o el Sol quedaban abiertos indefinidamente aunque
  miraras otra cosa.

## [1.5.1] — 2026-11-21

### Fixed
- **Corte interior mal encuadrado y oscuro**: al activar el corte, la cámara
  ahora vuela a la CARA ABIERTA (antes podía quedar mirando la cáscara cerrada
  o el corte de canto); las cúpulas internas tienen brillo propio por capa y
  una luz de acompañamiento (headlamp) ilumina el interior — el lado noche
  del planeta ya no queda en negro absoluto.
- **Cuerpos enfocados en su lado noche**: al enfocar cualquier cuerpo, la
  cámara se coloca del lado del Sol (cara iluminada). En cometas, perpendicular
  al radio solar: las colas cruzan el encuadre de lado, nunca en escorzo
  (de frente se leían como cuñas sin forma).
- **Colas de cometas más legibles**: envoltura iónica + núcleo interior
  brillante, abanico de polvo de 3 cintas más abierto y curvado, bordes más
  suaves (verificado por análisis de píxeles: degradado 723→2 a lo largo).

### Added
- Luz de acompañamiento que sigue a la cámara al enfocar/cortar
  (legibilidad didáctica sin sacrificar el realismo del terminador).
- QA funcional automatizado: 20 verificaciones E2E con Chrome headless
  (carga, backend, chips, escalas, sliders, tiempo, panel, pestañas, focus,
  corte interior, etiquetas, teclas, cometas).

## [1.5.0] — 2026-11-20

### Added
- **Cometas famosos con colas dinámicas**: 1P/Halley, 2P/Encke,
  67P/Churyumov–Gerasimenko y 109P/Swift–Tuttle, con elementos orbitales
  keplerianos reales (M0 en J2000 derivado de la fecha de perihelio) — órbitas
  hiperelípticas (e hasta 0,967) y retrógradas (Halley 162°, Swift–Tuttle 113°).
- **Cola iónica + cola de polvo**: la iónica (azul-cian, con estrías y fresnel
  volumétrico) apunta EXACTAMENTE en dirección anti-solar; la de polvo (dorada,
  dos capas curvadas) queda desviada y curvada contra la trayectoria por
  inercia. La actividad crece al acercarse al Sol (sublimación, línea de hielo
  ~4,5 UA): lejos del Sol son puntos tenues; en perihelio despliegan colas
  completas que "respiran". Las longitudes (estilizadas, ~0,9 UA máx.) se
  convierten con la misma transformación de distancias del sistema (coherente
  en modo real y didáctico).
- **Panel científico por cometa**: perihelio (q) y afelio (Q), último y próximo
  paso perihélico, sentido retrógrado, composición de la coma (H₂O, CO, CO₂…),
  estructura interna ("bola de nieve sucia") y misiones (Giotto, Vega, la
  Armada de Halley, Rosetta/Philae…), con nota educativa: las colas apuntan
  SIEMPRE lejos del Sol — el cometa no "deja rastro".
- Toggle **«Cometas (colas)»** en el panel de visibilidad, chips de navegación
  y etiquetas ☄️ clickeables (con selección y enfoque cinematográfico).
- Enfoque de cámara con piso de encuadre para núcleos diminutos (2–26 km):
  la cámara encuadra la región de coma + colas, no el puntito sub-píxel.
- Hook `window.__solarSetDate(días)` para pruebas E2E de viaje temporal.

### Changed
- **Solver de Kepler robusto para alta excentricidad**: Newton-Raphson con
  verificación de residuo y bisección garantizada como respaldo (f(E) es
  monótona creciente; la raíz vive en [M−e, M+e]) — necesario para e ≈ 0,97
  de Halley y Swift–Tuttle.

## [1.4.4] — 2026-09-06

### Fixed
- **Resplandor solar desproporcionado en modo 1:1**: el halo del Sol era 3,8× el
  radio del disco y bañaba la órbita de Mercurio, haciendo percibir al Sol más
  grande de lo que corresponde. En modo real ahora es compacto (2,1× el radio,
  opacidad 55%); en modo didáctico conserva su lucimiento. El disco solar en 1:1
  con tamaños ×25 ocupa ~30% del radio de la órbita de Mercurio (en proporción
  absoluta real es 1,2%, alcanzable con el multiplicador en 1×).

## [1.4.3] — 2026-09-06

### Fixed
- **Distancia proporcional real de las lunas en modo 1:1**: las órbitas lunares
  ahora escalan por el mismo multiplicador de tamaños, preservando la proporción
  real distancia/radio del planeta (la Luna a ~60 radios terrestres, no a 2,4
  como quedaba antes con cuerpos agrandados ×25). El sistema Tierra-Luna (y
  cada planeta con sus lunas) mantiene su geometría real exacta.

## [1.4.2] — 2026-09-06

### Fixed
- **Capas finas visibles**: grosor radial mínimo (~9 px) al pintar el disco —
  la corteza y los océanos ya se distinguen como bandas definidas en el borde
  (antes la corteza de 0,4% quedaba sub-píxel).
- **Cajas aún más separadas**: separación vertical mínima 42 → 58 px y las cajas
  se alejan un poco más del ancla (30 → 34 px).
- **Cascarones con aire**: offset radial 0,965 para que las cúpulas no se peguen
  a la cáscara exterior (sin franjas en el borde).

## [1.4.1] — 2026-09-06

### Fixed
- **Volumen interior del corte**: añadidos cascarones hemisféricos concéntricos
  (uno por capa, DoubleSide, núcleo con brillo leve) dentro de la mitad que
  permanece — el interior ahora se ve como “cebolla cortada” 3D en vez de una
  cáscara hueca (“una sola pared”), también durante la transición de apertura.
- **Etiquetas de capas sin encimarse**: push-apart vertical con separación
  mínima tras la proyección, y línea conectora real (con punto luminoso) desde
  cada ancla del disco hasta su caja.

## [1.4.0] — 2026-09-06

### Added
- **Corte interior animado (cutaway)** para cualquier cuerpo con capas:
  el planeta se “abre” — una mitad texturizada permanece, la otra se desvanece
  deslizándose, y en el plano central aparece un disco con los anillos
  concéntricos de sus capas internas (núcleo, manto, corteza…), generado desde
  los datos científicos de estructura (áreas proporcionales).
- **Etiquetas por capa con flecha**: cajas flotantes sobre cada anillo con nombre
  y porcentaje, expandibles al clic para leer la descripción científica de la capa.
- Tres formas de activarlo: botón ◫ del panel de detalles, botón «Ver corte 3D
  animado» en la pestaña Estructura, y hint flotante «🔭 Ver interior» que aparece
  al acercarse a un cuerpo enfocado.
- Al cerrar, todo vuelve animadamente al planeta normal.

## [1.3.0] — 2026-09-03

### Added
- **Texturas reales de alta resolución (2K)** para Sol, Mercurio, Venus, Tierra,
  Luna, Marte, Júpiter, Saturno (+ anillos reales PNG con canal alfa), Urano,
  Neptuno y Ceres — basadas en imágenes NASA/USGS distribuidas por
  [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0).
- **Tierra nivel detalle**: mapa diurno 2K + **normal map de relieve** + **capa de
  nubes independiente** (esfera 1.014×) con deriva levemente más rápida que la
  superficie. Continentes, océanos y casquetes polares claramente distinguibles.
- Sistema de fallback automático: si una textura real falla al cargar, se usa la
  procedural original (el repo sigue funcionando sin assets).

### Changed
- El Sol ahora respeta los colores reales de su textura (emissive neutro cálido).
- Lunas sin textura real disponible (galileanas, Titán, Encélado, Mimas, Plutón,
  Vesta…) mantienen sus texturas procedurales.

## [1.2.0] — 2026-09-03

### Fixed
- **Modo escala 1:1 Real**: el Sol y los planetas ya no distorsionan el sistema.
  Las distancias siempre fueron proporcionales reales, pero el multiplicador de
  tamaños por defecto (900×) agrandaba el Sol (109× la Tierra) hasta invadir las
  órbitas de Mercurio a Marte. Ahora el default es **25×**: los cuerpos se ven como
  discos proporcionales reales sin tapar órbitas.

### Changed
- Cámara: al cambiar de modo de escala (Real ↔ Didáctica) se re-encuadra
  automáticamente con una distancia coherente con las nuevas proporciones
  (si no hay un cuerpo bloqueado en seguimiento).
- Slider de tamaños en modo real: rango 1×–300× (1× = proporción total real).
- Plano cercano de cámara 0,05 → 0,01 y zoom mínimo 0,02 unidades: permite
  enfocar cuerpos pequeños a escala real sin clipping.
- Resplandor solar levemente reducido para no invadir la órbita de Mercurio
  en modo real.

## [1.1.1] — 2026-09-03

### Fixed
- **Botón de reapertura del panel de controles**: no respondía al clic porque heredaba
  `pointer-events: none` del contenedor del HUD. Ahora la pestaña flotante es
  directamente clicable (la tecla `H` ya funcionaba).

## [1.1.0] — 2026-09-03

### Added
- **Panel de controles colapsable**: el panel lateral izquierdo (escala, visibilidad,
  cuerpos) ahora puede ocultarse con el botón ✕ de su cabecera y reabrirse con la
  pestaña flotante que queda en la esquina superior izquierda. También responde a la
  tecla `H`. La preferencia se recuerda entre sesiones (`localStorage`).
- Este `CHANGELOG.md` para trackear los cambios del proyecto.

### Workflow
- Desde esta versión, cada cambio se desarrolla en una rama propia
  (`feat/…`, `fix/…`) y se integra a `main` por pasos.

## [1.0.0] — 2026-08-31

### Added
- Simulación interactiva 3D del Sistema Solar con rigor astronómico.
- **Render**: `THREE.WebGPURenderer` con init asíncrono, fallback automático a
  WebGL2 y `logarithmicDepthBuffer` para escalas astronómicas.
- **Física**: órbitas keplerianas con elementos J2000 (Standish/JPL); ecuación de
  Kepler por Newton-Raphson en CPU (cuerpos principales) y en GPU (cinturones).
- **Cinturones GPU**: 105 000 asteroides (Cinturón Principal con huecos de
  Kirkwood + Kuiper) animados por compute shaders TSL/WGSL, 1 draw call por cinturón.
- **Raycasting por instancia**: picking determinista en CPU al hacer clic para
  identificar el `instanceId` exacto; cada asteroide individual es inspeccionable.
- **Escalas**: modos 1:1 Real y Didáctica (`r′ = 10·√r`) con sliders en vivo de
  distancias y tamaños.
- **Tiempo**: pausa, inversión y multiplicadores desde tiempo real hasta 1 año/s,
  con fecha simulada desde J2000.
- **Cuerpos**: Sol, 8 planetas + Plutón, 8 lunas (Luna, galileanas, Titán,
  Encélado, Mimas) con jerarquía de órbitas locales; anillos de Saturno
  procedurales (divisiones de Cassini y Encke); atmósferas con shader Fresnel TSL.
- **HUD científico**: panel de detalles con 5 pestañas (Resumen, Estructura,
  Atmósfera, Física, Exploración), barras de composición, misiones históricas,
  etiquetas HTML proyectadas clickeables, chips de navegación y badge de backend.
- **Arte 100% procedural**: texturas por canvas 2D + fBm, sin assets binarios.
- Stack: TypeScript estricto, Vite, Tailwind CSS v4, Zustand (vanilla), Lucide.
