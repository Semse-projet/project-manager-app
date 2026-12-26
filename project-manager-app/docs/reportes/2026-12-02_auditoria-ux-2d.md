# 2026-12-02 — Auditoría UX/UI de pantallas 2D (propuestas, sin cambios de código)

Pedido del owner: "Auditar y proponer" las pantallas 2D sin pisar el trabajo de
UX en curso de otra sesión (#1219 y rondas previas). Este reporte solo propone;
no toca código.

**Fuentes:** logs HTTP de Railway (`semse-API` y `semse-web`, 25-nov a 2-dic),
capturas locales del detalle de proyecto en 1280 px y 390 px (sesión de prueba
local y API simulada) y lectura del código en `main` `15c701bd`.

## Hallazgos priorizados

| # | Pantalla | Hallazgo | Evidencia | Propuesta | Prioridad |
|---|---|---|---|---|---|
| 0 | `/worker/jobs/[jobId]` | **El botón "Enviar a revisión" nunca aparece y todos los hitos se ven "Pendiente".** La página compara `status` con claves en mayúsculas (`DRAFT`, `REJECTED`, `MILESTONE_META`), pero `GET /v1/jobs/:id/milestones` devuelve el estado en minúsculas (`toMilestoneRecord`: `milestone.status.toLowerCase()`) | Código (`page.tsx` líneas ~65 y ~409; `milestones.repository.ts` línea 92). No verificado en producción: el filtro de logs por ruta no devolvió datos | Normalizar con `.toUpperCase()` al leer el estado (cambio de una línea) y un test de contrato | **Crítica** |
| 1 | `/worker/jobs/[jobId]` | El PRO pide `/v1/jobs/:id/escrow` y `/payments`, que la API le niega (403) | Logs de producción: 403 repetidos del 21-nov al 2-dic para el mismo trabajo, desde la sesión de un trabajador en iPhone | No pedir finanzas del cliente desde el portal del trabajador, o mostrar "El pago lo gestiona el cliente" sin llamada | Alta |
| 2 | `/client/projects/[projectId]` | La tarjeta "Hitos" cuenta hitos de BuildOps (`/buildops/milestones`) y puede mostrar 0/0 cuando el proyecto canónico sí tiene hitos; "Avance" muestra 0 % por la misma razón | Captura local: "0/0 Hitos" y "0 % Avance" con 6 hitos en el gemelo | Usar los hitos del proyecto canónico (`/projects/:id/milestones`) cuando el id es canónico | Alta |
| 3 | `ProjectLifecycleProjectionPanel` | Si la proyección llega con otra forma, `projection.blockers[0]` lanza `TypeError` y la pantalla entera cae al error global | Reproducido en local con `data: []` (línea 130) | Validar la respuesta y mostrar "Proyección no disponible" en el panel | Alta |
| 4 | `/client/projects/[projectId]` (390 px) | Las 4 tarjetas de resumen se apilan a lo alto y ocupan media pantalla antes de las pestañas | Captura 390 px | Rejilla 2×2 en móvil | Media |
| 5 | `/client/projects/[projectId]` | 7 colores fijos (`#6366f1`, `#fb7185`, `#fbbf24`, `#86efac`…) fuera de los tokens del tema; "Riesgo" en inglés y mayúsculas ("LOW") | Código | Tokens (`--info`, `--error`, `--warn`, `--ok`) y "Bajo / Medio / Alto / Crítico" | Media |
| 6 | `/client/projects/[projectId]` | Las pestañas son botones sin `role="tab"`/`aria-selected` | Código | Patrón de pestañas accesible (tablist, flechas) | Media |
| 7 | BFF `ops/observer/latest` y `jobs/[jobId]/milestones` | Usan `fetchSemseDataForRequest`, que sin sesión puede recurrir a la identidad estática del servidor | Código | Migrar a `fetchSemseDataForAuthenticatedRequest` (revisar el resto de BFF de `/ops`) | Media (seguridad, defensa en profundidad: el middleware ya exige sesión) |
| 7b | `EvidenceChecklistCard` (detalle de trabajo) | Si su endpoint responde con otra forma, `.map` sobre `undefined` tumba toda la página al error global | Reproducido en local (línea 295) | Validar la respuesta y degradar solo la tarjeta | Alta |
| 8 | Respuestas JSON de la web | `application/json` sin `charset`; Safari en iPhone muestra "FricciÃ³n" al abrir el JSON en crudo | Diagnóstico del 2026-11-11 | Opcional: `charset=utf-8` centralizado (requiere spec) | Baja |
| 9 | Tracker y detalle de trabajo | Peticiones a `/me/geofence-sites` y `/me/location-preference` que responden 404 en cada carga mientras el flag de geocerca está apagado | Logs de producción | Cachear el "apagado" en la sesión del navegador para no repetir la llamada | Baja |
| 10 | Worker → API | 502 durante cada deploy (26 en 7 días) y 401 horarios por renovación del token del worker | Logs de producción | Reintento con espera en el worker y renovación anticipada del token (spec aparte) | Media (operación) |

## Qué no se tocó

- Pantallas en curso de la otra sesión (trabajos, propuestas, pagos, disputas,
  reseñas, órdenes de cambio).
- Ningún archivo de código. Cada propuesta de las filas 1–7 necesita su spec
  o entrar en una ronda de UX existente antes de implementarse.

## Siguiente paso sugerido

Agrupar 2, 4, 5 y 6 (detalle de proyecto del cliente) en una ronda de UX, y
1 y 3 como correcciones pequeñas con su spec. 7 y 10 van por seguridad y
operación.
