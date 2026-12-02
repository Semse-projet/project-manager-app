---
id: "ui.project-twin-3d"
title: "Gemelo 3D de cada obra: avance por hitos y clima, con vistas 2D y lista equivalentes"
domain: "ui"
sdd_version: "2.0"
version: "0.1"
status: "REVIEW"
owner: "semse-core"
risk: "medium"
code_status: "NOT_STARTED"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags:
  - "NEXT_PUBLIC_SEMSE_PROJECT_TWIN_ENABLED"
production_evidence: []
related_files:
  - "apps/web/app/(app)/client/projects/[projectId]/page.tsx"
  - "apps/web/components/semse/digital-twin/SemseDigitalTwinScene.ts"
  - "apps/web/components/semse/digital-twin/SemseDigitalTwin3D.tsx"
  - "apps/web/lib/digital-twin/view-model.ts"
  - "apps/web/app/api/semse/projects/[projectId]/route.ts"
  - "apps/api/src/modules/projects/projects.controller.ts"
  - "apps/api/src/modules/weather/weather.controller.ts"
  - "docs/specs/ui/ecosystem-digital-twin-3d.spec.md"
  - "docs/specs/operations/weather-provider-chain.spec.md"
related_tests:
  - "tests/unit/semse-digital-twin-view-model.test.ts"
related_endpoints:
  - "GET /v1/projects/:projectId"
  - "GET /v1/projects/:projectId/milestones"
  - "GET /v1/projects/:projectId/weather/alerts"
related_events: []
related_agents: []
last_verified: "2026-12-02"
---

# Spec: Gemelo 3D de cada obra

> Contrato ejecutable SDD 2.0. Reutiliza la base técnica del gemelo del
> ecosistema (`ui.ecosystem-digital-twin-3d`, #1157): escena Three.js bajo
> demanda, vista 2D y lista con los mismos datos. Código, CI, merge, deploy y
> activación se registran por separado.

**Decisión del owner (2026-12-02):** usar three.js para el gemelo 3D de cada
obra, el panel del trabajador y la ampliación del gemelo de admin. Este spec
cubre solo la obra; los otros dos tendrán spec propio. Pendiente: aprobar este
texto antes de implementar.

## 1. Problema y resultado

**Para quién:** el cliente que paga la obra y el profesional (PRO) que la
ejecuta.

**Problema:** el detalle de proyecto (`/client/projects/[projectId]`) muestra
los hitos como una lista de filas con estado y monto. No se ve de un vistazo
cuánto lleva la obra, qué parte está bloqueada, qué hito espera evidencia o
pago, ni si viene clima que afecte el trabajo.

**Resultado esperado:** una vista "Gemelo de la obra" donde la obra se dibuja
como un edificio que sube **un nivel por hito**, en el orden real (`sequence`).
Cada nivel muestra el estado del hito, su evidencia y su pago. Alrededor se
muestran las alertas de clima activas. Las tres vistas (3D, 2D y lista) usan el
mismo modelo de datos y la misma selección.

**Lo que no es:** no es un modelo BIM ni la geometría real de la obra. SEMSE no
tiene planos 3D de las obras. La vista lo dice en pantalla: "Representación del
avance por hitos, no del edificio real". Ningún dato ausente se inventa: un
hito sin fecha no muestra fecha, y sin alertas de clima se dice "Sin alertas de
clima" (o "Clima no disponible" si la consulta falla).

## 2. Alcance

### Incluido

- Modelo de vista puro `buildProjectTwinModel(project, milestones, weatherAlerts)`
  sin dependencias de Three.js, compartido por las tres vistas.
- **3D**: niveles apilados por `sequence`; color, patrón y etiqueta por estado;
  marcadores de evidencia y pago; aro exterior con las alertas de clima activas;
  órbita, zoom, selección, etiquetas DOM y "restablecer cámara".
- **2D**: el mismo edificio en corte vertical (SVG), navegable por teclado.
- **Lista**: tabla accesible con los mismos campos, en el orden del edificio.
- Panel de detalle del hito seleccionado: título, estado, monto, evidencia
  (`missing`/`partial`/`complete`), pago (`not_ready`/`ready_to_release`/
  `released`/`held`) y enlace a la acción que ya existe (ver hitos y pagos).
- Resumen: "N de M hitos completados" y estado del proyecto. Es un conteo, no
  un porcentaje de obra física.
- Estados de carga, error con reintento, vacío (proyecto sin hitos), clima no
  disponible y WebGL no disponible (cae a 2D con aviso).
- BFF nuevo `GET /api/semse/projects/[projectId]/weather-alerts` que envía a
  `GET /v1/projects/:projectId/weather/alerts` (endpoint ya existente, con
  `weather:read` y resource scope).
- Integración en `/client/projects/[projectId]` como sección "Gemelo de la
  obra", detrás de `NEXT_PUBLIC_SEMSE_PROJECT_TWIN_ENABLED`.

### Fuera de alcance

- Modelos BIM, IFC, glTF de la obra real o fotos texturizadas.
- Acciones desde el gemelo (aprobar, liberar pago, abrir disputa): solo enlaza
  a las pantallas que ya las hacen.
- Cuadrillas en obra, geocerca y posiciones de personas (datos personales; el
  spec del panel del trabajador decidirá qué se muestra allí).
- Nuevos endpoints de API, Prisma, migraciones o eventos.
- Páginas de BuildOps (`/buildops/projects/[projectId]`): usan otro id de
  proyecto; se evaluarán después.
- Las pantallas 2D en curso de otra sesión (#1219): este spec no las toca.

## 3. Actores, permisos y límites

| Actor | Permisos existentes | Puede | No puede |
|---|---|---|---|
| CLIENT de la org del proyecto | los que ya exigen `/v1/projects/:id`, `/milestones` y `weather:read` | Ver el gemelo de sus proyectos | Ver proyectos de otra org |
| PRO de la org asignada | los mismos | Ver el gemelo del proyecto asignado | Ver proyectos no asignados |
| Otros | — | Nada nuevo | — |

- El gemelo no añade autorización propia: cada llamada pasa por el BFF y la
  API existentes, que ya aplican tenant, org y resource scope.
- Si alguna llamada responde 403/404, la vista muestra el error de esa parte y
  no rellena con datos de otra fuente.

## 4. Escenarios y criterios de aceptación

### P1 — Ver el avance de la obra

- **AC-PT-01:** con hitos `APPROVED`, `SUBMITTED` y `DRAFT`, el modelo produce
  un nivel por hito en orden `sequence` ascendente; los hitos con `deletedAt`
  no aparecen (la API ya los filtra; el modelo lo comprueba igualmente).
- **AC-PT-02:** cada estado tiene color **y** etiqueta de texto y patrón
  distinguibles sin color: `PAID` y `APPROVED` → "Completado"; `SUBMITTED` y
  `AWAITING_REVIEW` → "En revisión"; `REJECTED` → "Requiere cambios";
  `DRAFT` → "Pendiente". Un estado desconocido se muestra "Desconocido", nunca
  como completado.
- **AC-PT-03:** el resumen cuenta `APPROVED` + `PAID` sobre el total y lo
  muestra como "N de M hitos completados". No se muestra un porcentaje de obra
  física.
- **AC-PT-04:** las tres vistas comparten selección: seleccionar un hito en la
  lista lo resalta en 2D y en 3D, y viceversa.

### P2 — Clima

- **AC-PT-05:** las alertas activas (`FORECAST`, `IMMINENT`, `ACTIVE`) se
  muestran con tipo (lluvia, nieve, viento, helada, calor), severidad, ventana
  horaria y oficios afectados, ordenadas por inicio. `ACTIVE` e `IMMINENT` se
  destacan.
- **AC-PT-06:** si `/weather-alerts` falla (incluido el 503 sin proveedores de
  `operations.weather-provider-chain`), la vista dice "Clima no disponible" y
  el resto del gemelo funciona.

### P3 — Accesibilidad, móvil y rendimiento

- **AC-PT-07:** Three.js se carga solo al abrir la vista 3D (import dinámico).
  La página sin abrir el 3D no añade el bundle de Three.js a su carga inicial.
- **AC-PT-08:** en pantallas de menos de 768 px y con
  `prefers-reduced-motion`, la vista inicial es 2D; el 3D se abre a petición.
  Con `prefers-reduced-motion` no hay animaciones de cámara ni de entrada.
- **AC-PT-09:** sin WebGL, el 3D no se monta y se muestra la vista 2D con el
  aviso "Tu dispositivo no muestra 3D; ves la vista 2D".
- **AC-PT-10:** 2D y lista son navegables por teclado (flechas y Tab, foco
  visible). Cada nivel tiene nombre accesible con título y estado. El canvas
  3D tiene `aria-hidden` y un resumen textual equivalente.
- **AC-PT-11:** la escena libera geometrías, materiales y el renderer al
  desmontarse, sin fugas al cambiar de vista varias veces.

### P4 — Activación

- **AC-PT-12:** sin `NEXT_PUBLIC_SEMSE_PROJECT_TWIN_ENABLED=true`, la página
  de proyecto queda exactamente como hoy.

## 5. Contratos

### Web (BFF)

`GET /api/semse/projects/[projectId]/weather-alerts` →
`GET /v1/projects/:projectId/weather/alerts`. Responde `{ data: WeatherAlert[] }`
y propaga el estado de error de la API (403/404/503) con `handleServerError`.

### Modelo de vista

```ts
type TwinLevel = {
  id: string; sequence: number; title: string;
  state: "done" | "review" | "changes" | "pending" | "unknown";
  label: string; amount: number | null;
  evidence: "missing" | "partial" | "complete" | "unknown";
  payment: "not_ready" | "ready_to_release" | "released" | "held" | "unknown";
};
type TwinWeather = { id: string; eventType: string; severity: string;
  status: "FORECAST" | "IMMINENT" | "ACTIVE"; startTime: string; endTime: string;
  affectedTrades: string[] };
type ProjectTwinModel = { projectStatus: string; levels: TwinLevel[];
  completed: number; total: number; weather: TwinWeather[] | "unavailable" };
```

### UI

Sección "Gemelo de la obra" con selector 3D / 2D / Lista, resumen, panel de
detalle y franja de clima. Texto en español e inglés (i18n existente). Tokens
de diseño del tema; sin colores fijos que rompan el modo oscuro.

### Agente/Prometeo

Sin cambios.

## 6. FSM, eventos y reconstrucción

Solo lectura. Refleja los estados de `MilestoneStatus` y `ProjectStatus` sin
transiciones nuevas. El gemelo se reconstruye siempre desde las respuestas de
la API; no guarda estado propio.

## 7. Datos y migración

Sin migración ni almacenamiento. No se guardan respuestas en `localStorage`;
solo la preferencia de vista (3D/2D/lista) por usuario en el navegador.

## 8. Observabilidad, despliegue y activación

- Product Intelligence existente: `project_twin_opened` con la vista elegida y
  `project_twin_webgl_unavailable`. Sin ids de proyecto en texto libre.
- Activación **[DUEÑO]**: `NEXT_PUBLIC_SEMSE_PROJECT_TWIN_ENABLED=true` en
  `semse-web`. Es una variable de compilación de Next.js: requiere redeploy.
- Rollback: quitar la variable y redeploy, o revertir el PR. Sin datos.

## 9. Tests requeridos

- Unitarios del modelo (`tests/unit/project-twin-model.test.ts`): orden por
  `sequence`, mapeo de estados incluido desconocido, conteo, clima activo y
  ordenado, clima no disponible, proyecto sin hitos (AC-PT-01 a 06).
- Unitarios del BFF de clima: propaga 503 y 403 sin transformar.
- E2E Playwright con la API simulada (patrón existente del gemelo de admin):
  selección compartida, teclado en 2D y lista, 2D por defecto en 390 px,
  aviso sin WebGL, flag apagado = página igual (AC-PT-04, 07 a 10, 12).
- Verificación visual local en 390 px y escritorio, tema claro y oscuro.

## 10. Mapa de implementación

### Web

- `apps/web/lib/project-twin/model.ts` (modelo puro).
- `apps/web/components/projects/twin/` (`ProjectTwin.tsx`,
  `ProjectTwin3D.tsx` con import dinámico, `ProjectTwinScene.ts`,
  `ProjectTwin2D.tsx`, `ProjectTwinList.tsx`, `ProjectTwinWeather.tsx`).
- Reutilizar del gemelo de admin el patrón de montaje y liberación de la
  escena, la detección de WebGL y los controles de cámara.
- `apps/web/app/api/semse/projects/[projectId]/weather-alerts/route.ts`.
- `apps/web/app/(app)/client/projects/[projectId]/page.tsx`: sección detrás
  del flag.

### API / Worker / DB

Sin cambios.

## 11. Investigación externa

- Three.js r170 (ya en `apps/web`): `dispose()` de geometrías, materiales y
  `WebGLRenderer` al desmontar; `InstancedMesh` para niveles repetidos.
- WCAG 2.2: alternativa textual equivalente para contenido no textual (1.1.1),
  uso del color (1.4.1), animación por interacción (2.3.3,
  `prefers-reduced-motion`).

## 12. Gates de cierre

- [ ] Spec `APPROVED` por el owner.
- [ ] Tests de §9 en rojo y luego en verde.
- [ ] Build y lint de la web; `pnpm spec:validate:strict`.
- [ ] Verificación visual en 390 px y escritorio, tema claro y oscuro.
- [ ] CI del PR en verde; merge con autorización del owner.
- [ ] Deploy de `semse-web` verificado; activación por flag con autorización.
