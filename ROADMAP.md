# 🗺️ ROADMAP — hacia la versión profesional científica

Backlog priorizado del cronjob semanal de mejora. El agente toma el primer
ítem **pendiente** completable, lo implementa con el workflow del repo y lo
marca. Regla: máximo 1 feature por semana, nunca romper main.

| # | Estado | Versión objetivo | Ítem | Notas |
|---|--------|------------------|------|-------|
| 1 | ✅ hecho (v1.7.0) | 1.7.0 | **Volumetría de colas de cometas** | Quads instanciados (InstancedMesh + PlaneGeometry) billboardados a cámara, textura gaussiana + ruido animado por instancia vía instanceColor (CPU, no shader: más seguro entre backends). Verificado por píxeles: +70k px de glow aditivo en macro, A/B determinista por período de breathe. | 
| 2 | pendiente | 1.8.0 | **Selector de fecha (viaje temporal)** | `date-picker`, botón `Hoy` y perihelios de Halley (`feb 1986` / `jul 2061`) ya hechos en v1.6.0. Quedan pendientes eclipses conocidos y otros hitos históricos (Voyager 2, Philae, New Horizons). |
| 3 | pendiente | 1.9.0 | **Tour guiado cinematográfico** | Secuencia: Sol → planetas → cometas con paneo automático + ficha narrada por parada. Botón ▶ Tour, saltar/parar. |
| 4 | pendiente | 2.0.0 | **Captura de imagen compartible** | Botón 📷 → PNG del canvas (render extra con preserveDrawingBuffer o copyTextureToTexture→canvas) + marca "solar-system-webgpu · fecha simulada". Descarga directa. |
| 5 | pendiente | 2.1.0 | **Modo científico pro** | Panel con datos observacionales: magnitud aparente, distancia a la Tierra en vivo (AU + min-luz), tamaño angular desde la Tierra. Efemérides aproximadas desde los propios elementos keplerianos. |
| 6 | pendiente | 2.2.0 | **Comparador de cuerpos** | Vista dividida: 2 cuerpos lado a lado a escala real relativa con barras de datos (gravedad, densidad, temperatura…). |
| 7 | pendiente | 2.3.0 | **Sistema de anillos para todos** | Urano/Júpiter/Neptuno con anillos tenues reales (ya existen datos) + mejorar Saturno con iluminación trasera. |
| 8 | pendiente | 2.4.0 | **PWA + offline** | Service worker + manifest: installable, funciona sin red (texturas ya viven en el bundle). |
| 9 | pendiente | 2.5.0 | **i18n EN/ES** | Toggle de idioma en HUD. Textos de datos ya estructurados en celestialData. |
| 10 | pendiente | 3.0.0 | **Modo WebXR/VR** | Inmersión básica con three WebXR (controladores opcional). |

## Hechos
- v1.7.0 (2026-11-28): volumetría de colas de cometas (puffs instanciados con
  instanceColor, billboards CPU) + QA por píxeles con A/B determinista +
  blindaje del flake en checks 7/7c del qa-full. 60 fps WebGPU.
- v1.6.1 (2026-11-21): corte octante 3D + blindaje de arranque (sin registrar
  en changelog en su momento; retro-documentado).
- v1.6.0 (2026-11-21): rigor científico, responsive móvil y date-picker básico
  (base del ítem 2).
- v1.5.1 (2026-11-21): corte interior visible + encuadres guiados + colas legibles + QA E2E 20/20.
- v1.5.0 (2026-11-20): cometas Halley/Encke/67P/Swift-Tuttle con colas dinámicas.

## Aprendizajes
- **instanceColor funciona en InstancedMesh + MeshBasicNodeMaterial** (WebGPU y
  WebGL): multiplica el color del material sin shader custom — ideal para
  brillo animado por partícula. setColorAt() inicializa el buffer.
- **A/B de capas animadas**: capturar el "OFF" exactamente un período del
  breathe (2π/ω) después del "ON" — la resta de píxeles mide SOLO la capa
  nueva (0 px de ruido en la práctica).
- **El ruido animado se puede hacer desde CPU** (matrices + colores por
  instancia) cuando el shader es arriesgado entre backends; con ~300
  partículas/cometa el costo por frame es despreciable (60 fps).
