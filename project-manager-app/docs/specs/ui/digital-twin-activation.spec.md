---
id: "ui.digital-twin-activation"
title: "Activación del gemelo digital SEMSE: descubribilidad y telemetría first-party"
domain: "ui"
sdd_version: "2.0"
version: "1.1"
status: "REVIEW"
owner: "semse-core"
risk: "medium"
code_status: "NOT_STARTED"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
verification_scope: "none:spec-en-revision-pendiente-de-aprobacion-del-owner"
feature_flags: []
production_evidence: []
related_files:
  - apps/web/components/landing/landing-footer.tsx
  - apps/web/app/sitemap.ts
  - apps/web/app/semse-consciousness-map/page.tsx
  - apps/web/components/semse/semse-consciousness-map.tsx
  - apps/web/components/semse/digital-twin/SemseDigitalTwin.tsx
  - apps/web/components/semse/digital-twin/SemseDigitalTwin2D.tsx
  - apps/web/app/(app)/admin/consciousness/page.tsx
  - apps/web/app/semse-api.ts
  - apps/web/lib/product-intelligence.ts
  - apps/web/app/api/semse/product-intelligence/ingest/route.ts
  - apps/web/app/api/semse/product-intelligence/funnel/route.ts
  - packages/schemas/src/product-events.schema.ts
  - packages/product-events/src/index.ts
  - apps/api/src/modules/product-intelligence/product-intelligence.controller.ts
  - apps/api/src/modules/product-intelligence/product-intelligence.service.ts
  - docs/specs/platform/product-intelligence.spec.md
  - docs/specs/ui/ecosystem-digital-twin-3d.spec.md
related_tests:
  - tests/e2e-semse/semse-digital-twin.spec.ts
  - packages/product-events/test/product-events.test.ts
related_endpoints:
  - "POST /v1/product-intelligence/ingest"
  - "GET /v1/product-intelligence/funnel"
  - "POST /api/semse/product-intelligence/ingest"
  - "GET /api/semse/product-intelligence/funnel"
related_events:
  - twin.map_view
  - twin.view_switch
  - twin.flow_play
  - twin.webgl_fallback
related_agents: []
last_verified: ""
date: "2026-11-28"
author: "Kimi"
spec_index: "docs/SPEC_INDEX.md"
---

# Spec: Activación del gemelo digital SEMSE: descubribilidad y telemetría first-party

> Estado de autorización: este spec se entrega en `REVIEW`. No autoriza escribir
> código. La implementación requiere que el owner lo promueva a `APPROVED`.
> Las decisiones de diseño recogidas aquí (enlace en footer público, telemetría
> first-party, panel dentro de `/admin/consciousness`) fueron delegadas por el
> owner el 2026-11-28.

> Enmienda v1.1 (2026-11-28): la auditoría estática del snapshot `c1e157b9`
> (P2-13) reveló que el repositorio SÍ tiene infraestructura de analítica de
> producto — Product Intelligence (spec `platform/product-intelligence.spec.md`,
> APPROVED 2026-07-13). La v1.0 proponía endpoints, store y BFF nuevos que
> duplicaban esa infraestructura; esta versión la reutiliza y corrige el
> problema declarado en §1.

## 1. Problema y resultado

**Para quién:** visitantes públicos de la landing (descubrimiento) y el equipo
operativo de SEMSE (decisión con datos).

**Problema:** el gemelo digital `/semse-consciousness-map` está fusionado
(#1157) y desplegado en producción desde el 2026-11-19, pero no está enlazado
desde ningún componente de la aplicación ni incluido en `app/sitemap.ts`:
está publicado por topología, no por decisión. Además, aunque el repositorio
tiene Product Intelligence (ver §11), los cuatro eventos del gemelo no están
en su allowlist, el mapa no emite nada y ningún admin puede ver su uso:
nadie puede saber si la página se usa ni decidir su futuro con evidencia.

**Corrección v1.1:** la v1.0 afirmaba «sin infraestructura de analítica de
producto». Falso: existen el SDK `@semse/product-events` (PI-02.2), el cliente
web `apps/web/lib/product-intelligence.ts` (PI-05), el módulo API
`product-intelligence` con ingesta pública, funnel admin, engines de fricción
y retención (PI-04/05.2/06/07/08), y rutas BFF de ingesta y funnel. Lo que
falta es únicamente: los eventos del gemelo en la allowlist, la emisión desde
el mapa y la visibilidad admin de sus contadores.

**Resultado esperado:** la página es descubrible desde el footer público y por
buscadores vía sitemap; cuatro eventos clave del mapa se registran a través de
Product Intelligence (persistidos, redactados, con retención de 30 días); y un
admin ve esos contadores dentro de `/admin/consciousness`. Con esa señal el
owner puede decidir mantener, promocionar o retirar el gemelo con datos reales.

## 2. Alcance

### Incluido

- Enlace «Gemelo digital» en la columna «Plataforma» de `LandingFooter`,
  apuntando a `/semse-consciousness-map`.
- Entrada de `/semse-consciousness-map` en `apps/web/app/sitemap.ts`.
- Cuatro eventos nuevos en `PRODUCT_EVENT_ALLOWLIST`
  (`packages/schemas/src/product-events.schema.ts`), siguiendo la convención
  `namespace.action` del archivo:
  - `twin.map_view` — sin props; el montaje del mapa.
  - `twin.view_switch` — prop `view` (`3d`/`2d`/`list`).
  - `twin.flow_play` — prop `flow` (ID estable del flujo reproducido).
  - `twin.webgl_fallback` — sin props; la vista 3D no está disponible y se
    sirve el fallback.
- Emisión desde el cliente del mapa con el SDK existente
  (`trackProductEvent` de `apps/web/lib/product-intelligence.ts`): `map_view`
  al montar (deduplicado por carga de página, guardia en módulo), `view_switch`
  al alternar vistas, `flow_play` al reproducir un flujo, `webgl_fallback` al
  caer al fallback. La emisión hereda el kill switch
  (`NEXT_PUBLIC_PRODUCT_INTELLIGENCE_ENABLED`), la clase de consentimiento
  `essential` (sin `userId`), la redacción en cliente y el batching idempotente
  ya aprobados en PI.
- Sección «Gemelo digital — señales de uso» dentro de `/admin/consciousness`
  (sin ruta admin nueva), alimentada por el funnel existente
  (`GET /api/semse/product-intelligence/funnel`, BFF ya presente), filtrando
  los eventos `twin.*` y mostrando la ventana (`since`/`windowDays`) que el
  endpoint devuelve. Estados loading/empty/ready/error y un estado explícito
  «telemetría deshabilitada» cuando la API responde 403 por kill switch.
- Tests: allowlist (schema), emisión deduplicada, estados UI de la sección,
  presencia del enlace y de la entrada de sitemap, y E2E del recorrido
  footer → mapa → contador en la suite SEMSE autenticada.

### Fuera de alcance

- Endpoints, stores, tablas o BFF nuevos de telemetría: se reutiliza Product
  Intelligence tal cual. (La v1.0 los proponía; quedan descartados.)
- Analítica de terceros (PostHog, Google Analytics, Plausible, Umami u otra),
  cookies nuevas, fingerprinting, funnels adicionales, retención distinta de
  la de PI (30 días identificable, 90 días señales).
- Cambios en el modelo de consentimiento de PI (banner, clase `standard` con
  `userId`): se opera en clase `essential` como el resto de la web.
- Activar los kill switches (`PRODUCT_INTELLIGENCE_ENABLED`,
  `NEXT_PUBLIC_PRODUCT_INTELLIGENCE_ENABLED`, `PI_INGEST_ENABLED`) en
  producción: decisión del owner con autorización específica de
  variables/entorno; NO forma parte de este incremento de código.
- Cambios en Railway, DNS, TLS o dominios propios.
- Modificar la visualización o los datos del gemelo (eso pertenece a
  `ui.ecosystem-digital-twin-3d`).
- Autenticar la ruta pública del mapa: permanece pública.
- SEO activo, campañas, cambios en `robots.ts` o en la landing fuera del
  enlace del footer.
- P2-13 de la auditoría (tests de `packages/product-events` fuera del CI
  principal): se registra como deuda adyacente con recomendación de conectar
  la suite al gate; no forma parte de este incremento.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Visitante anónimo | Ninguno (ingesta PI `@Public` con `ThrottlerGuard` global) | Batch de telemetría clase `essential`; el tenant del batch lo fija el servidor (`x-tenant-id` o `tenant_default`) | Emitir los cuatro eventos `twin.*` con props de la allowlist | Leer métricas, emitir eventos fuera de la allowlist, añadir props fuera de la allowlist, identificar personas |
| Operador admin autenticado | `ops:dashboard:read` existente | El que ya aplica al funnel PI y al resto de `/v1/ops/*` | Leer contadores y sesiones de la ventana vía BFF funnel | Resetear contadores (no hay API), ver contenido de campos (no existe clave para ello por diseño) |

- Tenant boundary: lo mantiene Product Intelligence (`tenantId` en sesión,
  batch y evento). El gemelo es una ruta pública global; sus contadores se
  leen con el mismo filtro de tenant que el resto del funnel.
- Datos `privacyCritical`: heredado de PI. El SDK redacta
  emails/teléfonos/direcciones en cliente y el servicio re-redacta en servidor;
  `userId` es `null` en clase `essential`; `anonymousId` es aleatorio (no
  derivado de PII) y `sessionId` es un UUID por pestaña. Son seudónimos
  aleatorios, no fingerprint de dispositivo. Retención: 30 días lo
  identificable, 90 días las señales agregadas (`runRetention`, PI-03.2).
- Requisitos de auditoría: la ingesta no escribe `audit_log` (no hay actor
  autenticado); el ledger de `productIngestBatch` garantiza idempotencia por
  `batchId`. Los contadores no alimentan decisiones financieras ni de
  seguridad.

## 4. Escenarios y criterios de aceptación

### P1 — Descubrimiento desde la landing

```gherkin
DADO la landing pública desplegada
CUANDO un visitante llega al footer
ENTONCES ve el enlace «Gemelo digital» en la columna «Plataforma»
Y al pulsarlo navega a /semse-consciousness-map
Y el montaje del mapa registra exactamente un twin.map_view por carga de página
```

Criterios:

- El enlace es un `Link` más de `FOOTER_COLS`; no altera otros enlaces ni el
  layout del footer.
- `GET /sitemap.xml` incluye la URL `/semse-consciousness-map` con el `base`
  ya usado por el archivo.

### P1 — Señal visible para operaciones

```gherkin
DADO un admin autenticado con ops:dashboard:read
Y Product Intelligence habilitado en la API
CUANDO abre /admin/consciousness
ENTONCES ve la sección «Gemelo digital — señales de uso»
Y los totales de twin.map_view, twin.view_switch, twin.flow_play y
  twin.webgl_fallback de la ventana solicitada
Y la fecha desde la que cuenta (since del funnel)
```

### P2 — Ingesta robusta y anónima (heredada de PI)

```gherkin
DADO la ingesta pública de Product Intelligence
CUANDO llega un batch con evento fuera de la allowlist o props no permitidas
ENTONCES el schema Zod responde 400 y nada se persiste
CUANDO se reintenta un batch ya aceptado con el mismo batchId
ENTONCES responde duplicated=true sin duplicar eventos
```

Casos borde:

- [ ] Doble montaje por React StrictMode o navegación con caché: `map_view` se
  deduplica por carga de página en el cliente (guardia en módulo), sin
  identificadores adicionales.
- [ ] Kill switch desactivado (`PRODUCT_INTELLIGENCE_ENABLED !== "true"`): la
  sección admin muestra el estado «telemetría deshabilitada» y la emisión
  cliente es no-op total; nunca se muestran ceros como si fueran medición.
- [ ] Contadores en cero dentro de una ventana: la sección muestra estado
  empty honesto, nunca números inventados.
- [ ] Lectura del funnel sin sesión o sin `ops:dashboard:read`: misma
  respuesta de denegación que el resto de rutas ops (401/403 vía BFF).
- [ ] La retención de PI borra lo identificable a los 30 días: la sección
  muestra siempre la ventana (`since`/`windowDays`) para no interpretar los
  totales como históricos acumulados.

## 5. Contratos

### API — reutilizada, sin API nueva

```yaml
existing_write:
  upstream: POST /v1/product-intelligence/ingest
  auth: public (@Public)
  rate_limit: ThrottlerGuard global
  input_schema: productEventBatchSchema (@semse/schemas) — valida allowlist de
    eventos y props; batchId idempotente; consentClass essential sin userId
  errors:
    400: batch inválido (evento o prop fuera de allowlist)
    403: PI_INGEST_ENABLED=false o PRODUCT_INTELLIGENCE_ENABLED≠true
    413: batch supera PRODUCT_EVENT_BATCH_MAX (50)
existing_read:
  upstream: GET /v1/product-intelligence/funnel?days=30
  auth: required
  permissions: [ops:dashboard:read]
  output_schema:
    windowDays: number
    since: string # ISO-8601
    sessions: number
    events: [{ name: string, count: number }] # se filtran los twin.* en UI
  errors:
    401: sin sesión
    403: sin permiso o PI deshabilitado
changes: cuatro entradas nuevas en PRODUCT_EVENT_ALLOWLIST; nada más
```

### Allowlist — entradas nuevas en `@semse/schemas`

```yaml
"twin.map_view": []
"twin.view_switch": ["view"]   # view ∈ 3d|2d|list
"twin.flow_play": ["flow"]     # ID estable del flujo de valor
"twin.webgl_fallback": []
```

- Los nombres cumplen el regex `namespace.action` del schema.
- Los valores de props son escalares y nunca contenido de usuario; el diseño
  de PI no admite valores de campos de formulario.
- Estos eventos NO se añaden a `ESSENTIAL_EVENTS`: la clase `essential` de la
  web ya los admite; `restricted` los descartaría, igual que el resto de
  eventos de recorrido.

### BFF (web) — reutilizado, sin rutas nuevas

```yaml
POST /api/semse/product-intelligence/ingest:
  ya existe; proxy de la ingesta pública
GET /api/semse/product-intelligence/funnel:
  ya existe; proxy autenticado del funnel (patrón fetchSemseDataForRequest)
```

### UI

```yaml
surfaces:
  - landing footer (enlace)
  - /sitemap.xml (entrada)
  - /admin/consciousness (sección de señales)
states:
  - loading
  - empty
  - ready
  - error
  - disabled # PI deshabilitado por kill switch (403 del funnel)
required_behavior:
  - la sección muestra since/windowDays junto a los totales
  - contadores en cero renderizan empty, no cifras falsas
  - disabled renderiza «telemetría deshabilitada», no ceros
  - el mapa público no muestra UI nueva; la telemetría es invisible
```

### Agente/Prometeo

No aplica: no se añaden tools, prompts, agentes ni citas.

## 6. FSM, eventos y reconstrucción

- Estado/FSM afectado: ninguno de dominio.
- Invariantes: `docs/foundation/DOMAIN_INVARIANTS.md` sin cambios.
- Eventos declarados: los cuatro `twin.*` son ProductEvents (qué hizo el
  usuario en la UI), NO DomainEvents; el schema de PI lo dice explícitamente.
  No se añaden a `docs/foundation/EVENT_CATALOG.md`, no usan outbox ni
  consumidores.
- Replay/rebuild: los contadores se derivan de las tablas PI (evento, sesión,
  batch); la fuente de verdad es el ledger de PI con su retención.
- DLQ/compensación: no aplica; el reintento con el mismo `batchId` es no-op
  idempotente.

## 7. Datos y migración

- Modelos Prisma: ninguno nuevo. Las tablas de PI (`ProductEvent`,
  `ProductSession`, `ProductIngestBatch`, `FrictionSignal`) ya existen;
  `migration_status: NOT_APPLICABLE`.
- Migración, expand/contract, backfill, drift: no aplican.
- Compatibilidad hacia atrás: añadir entradas a la allowlist no invalida
  eventos existentes; la página del mapa, el footer y el sitemap actuales
  siguen funcionando si la ingesta está deshabilitada (el SDK es no-op).
- Rollback de código: revertir el PR retira enlace, sitemap, entradas de
  allowlist, emisión y sección admin. Los eventos `twin.*` ya persistidos en
  PI expiran por la retención normal (30 días); no requieren borrado.
- Rollback/forward-fix de datos: no aplica.

## 8. Observabilidad, despliegue y activación

- Métricas/SLO: los contadores del funnel son la métrica. La ingesta PI ya
  registra rechazos en `MetricsService`; los cuatro eventos heredan esa
  observabilidad.
- Logs/traces/correlation: los existentes de PI (request id, redacción en
  servidor). El payload redactado se persiste con las garantías de PI.
- Health/readiness: sin cambios.
- Feature flags/allowlists: la activación de la telemetría depende de flags
  EXISTENTES que hoy están OFF por defecto en producción
  (`PRODUCT_INTELLIGENCE_ENABLED`, `NEXT_PUBLIC_PRODUCT_INTELLIGENCE_ENABLED`;
  la ingesta además admite `PI_INGEST_ENABLED=false`). Habilitarlos es una
  decisión del owner sobre variables de entorno, fuera de este PR y con
  autorización específica. La activación del ENLACE no depende de flags.
- Plan de canary: no aplica a un enlace y contadores anónimos; la verificación
  de producción se lista abajo.
- Evidencia de producción requerida tras el deploy (observación directa, no
  conclusiones de workflows — auditoría P1-14/P2-10/P2-14: un `success` de
  workflow no prueba qué SHA se sirve ni el estado actual, y el health gate
  comprueba liveness, no readiness):
  1. Footer de la landing mostrando «Gemelo digital» y navegando al mapa
     (respuesta HTML real).
  2. `/sitemap.xml` incluyendo la ruta (respuesta real).
  3. Un `twin.map_view` registrado tras una visita real y visible en la
     sección admin de `/admin/consciousness` con su `since` — sólo si el
     owner habilitó los flags de PI.
- Señal de rollback: enlace roto en producción, rechazos 400 inesperados por
  allowlist, o regresión en la landing o en el mapa → revert del PR.
- Owner operativo: `semse-core`.

## 9. Tests requeridos

- [ ] Schema (`@semse/schemas`): las cuatro entradas existen, cumplen el
  formato `namespace.action`, rechazan props fuera de la allowlist y aceptan
  las props declaradas. Ejecutar la suite de `packages/product-events` en esta
  verificación (auditoría P2-13: hoy no la invocan los scripts principales;
  conectarla al gate es deuda adyacente, no de este incremento).
- [ ] Web: emisión deduplicada de `map_view` por carga de página; `view_switch`
  con `view` correcta; `flow_play` con el ID del flujo; `webgl_fallback` sólo
  cuando el fallback se sirve; no-op total con el kill switch apagado.
- [ ] UI: sección admin en loading/empty/ready/error/disabled; el enlace
  presente en el footer; `since` visible junto a los totales.
- [ ] Sitemap: la ruta aparece en la salida de `app/sitemap.ts`.
- [ ] E2E: footer → mapa registra `twin.map_view` y la sección admin lo
  refleja. Debe correr en la suite SEMSE autenticada contra el stack real
  (Web/API/DB): la auditoría P1-13 demuestra que el E2E ordinario usa un
  servidor estático y que los casos autenticados hacen skip ante 502/503.
  Regla de cierre: un skip NO cuenta como aprobado; si las dependencias no
  están disponibles, el gate queda rojo, no verde.
- [ ] Smoke autenticado en producción tras el deploy (ver evidencia §8).

## 10. Mapa de implementación

### Schemas

- `packages/schemas/src/product-events.schema.ts`: cuatro entradas nuevas en
  `PRODUCT_EVENT_ALLOWLIST` (ver §5). Sin cambios en schemas de batch/sesión.

### Web

- `apps/web/components/landing/landing-footer.tsx`: enlace en `FOOTER_COLS` ›
  «Plataforma».
- `apps/web/app/sitemap.ts`: entrada nueva con el `base` existente.
- `apps/web/components/semse/digital-twin/SemseDigitalTwin.tsx`,
  `SemseDigitalTwin2D.tsx`, controles y `semse-consciousness-map.tsx`: puntos
  de emisión con `trackProductEvent` existente (`twin.view_switch`,
  `twin.flow_play`, `twin.webgl_fallback`); guardia de dedupe de
  `twin.map_view` por carga (módulo local, p. ej.
  `apps/web/lib/digital-twin/telemetry.ts` como wrapper fino sobre
  `lib/product-intelligence.ts`, sin identidad propia).
- `apps/web/app/(app)/admin/consciousness/page.tsx`: sección de señales
  leyendo el funnel BFF existente; filtro `twin.*`; estados §5.
- `apps/web/app/semse-api.ts`: helper de lectura del funnel (o reutilizar el
  fetch existente de PI si ya hay uno) filtrado a eventos `twin.*`.

### API

- Ningún archivo nuevo o modificado: se consumen la ingesta y el funnel de
  Product Intelligence ya existentes.

### Worker/Packages/DB

- Sin cambios. Sin Prisma nuevo, sin migraciones, sin workers nuevos.

### Tests

- `packages/product-events/test/product-events.test.ts` (extender con los
  cuatro eventos si aplica) y tests del schema.
- Tests web de emisión y de la sección admin.
- `tests/e2e-semse/semse-digital-twin.spec.ts` (extender) o
  `tests/e2e-semse/digital-twin-activation.spec.ts` (nuevo).

## 11. Investigación externa e interna

Tres fuentes primarias (2026-11-28):

1. Auditoría estática interna del snapshot `c1e157b9` (2026-11-28): P2-13
   documenta `packages/product-events` (tests de consentimiento y redacción
   fuera del CI principal); P1-13 el E2E estático; P2-01 el BFF sin
   validación CSRF específica; P1-14/P2-10/P2-14 que un `success` de workflow
   no acredita el SHA servido ni readiness. Aplicado: este spec reutiliza PI
   (corrigiendo el §1 de la v1.0), exige E2E en la suite autenticada real con
   «skip ≠ aprobado», y exige evidencia de producción por observación directa.
   P2-01 no aplica a nuevas rutas porque este incremento no crea ninguna: la
   ingesta pública ya existe con ThrottlerGuard y sin credenciales de sesión,
   y el funnel admin usa el BFF autenticado existente.
2. Spec interno `docs/specs/platform/product-intelligence.spec.md` (APPROVED
   2026-07-13) y código PI leído el 2026-11-28: SDK `@semse/product-events`
   (kill switch, consentClass, allowlist de props, redacción en cliente,
   batching idempotente), cliente web PI-05 (clase `essential`, sessionId por
   pestaña, anonymousId aleatorio), API PI (ingesta `@Public` con Zod y
   ThrottlerGuard, funnel con `ops:dashboard:read`, retención 30/90 días,
   ledger idempotente por `batchId`), BFF de ingesta y funnel ya presentes.
   Aplicado: los cuatro eventos se integran en esa allowlist y la sección
   admin consume el funnel existente.
3. Plausible (plausible.io) y Umami (umami.is): conteo agregado con seudónimos
   rotativos/aleatorios y sin cookies de seguimiento como modelo de privacidad
   en analítica first-party. El modelo de PI (seudónimos aleatorios, redacción,
   retención corta, sin userId en clase `essential`) es comparable; no se
   introduce ningún tercero.

- Aplicado ahora: reutilizar PI en vez de construir un `TwinTelemetryStore`
  en memoria con endpoints propios (diseño v1.0, descartado por duplicar
  infraestructura aprobada y por perder persistencia).
- Backlog: promoción a clase `standard` con banner de consentimiento (PI-05),
  serie temporal diaria de eventos del gemelo si la señal lo justifica, y
  conexión de la suite `packages/product-events` al CI principal (P2-13).
- Descartado: PostHog/GA4 (terceros y consentimiento), contadores en memoria
  (v1.0; reset por deploy y sin ventana honesta), endpoints `/v1/ops/twin/*`
  propios (duplican la ingesta y el funnel de PI), identificadores adicionales
  más allá de los seudónimos aleatorios de PI.

## 12. Gates de cierre

- [ ] Spec enlazado por `pnpm spec:index`.
- [ ] Spec promovido a `APPROVED` por el owner antes de cualquier código.
- [ ] Spec, plan, tasks, analyze y checklist coherentes.
- [ ] Tests derivados del spec rojos antes de implementar y verdes después.
- [ ] `pnpm spec:validate:strict` verde.
- [ ] Migración `NOT_APPLICABLE` confirmada; rollback por revert documentado.
- [ ] CI `PASS`; la suite de `packages/product-events` ejecutada al menos en
  la verificación dirigida de este incremento (P2-13).
- [ ] PR fusionado y SHA registrado.
- [ ] Deployment terminal `DEPLOYED`.
- [ ] Evidencia de producción §8 capturada por observación directa (footer,
  sitemap, contador, panel) — no por conclusiones de workflows.
- [ ] Estado de los flags de PI en producción confirmado con el owner; su
  habilitación queda registrada como decisión separada con autorización
  específica de variables de entorno.
- [ ] `production_evidence` y `last_verified` actualizados.
- [ ] Sólo entonces `status: VERIFIED`.
