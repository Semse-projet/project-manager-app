---
id: "ui.digital-twin-activation"
title: "Activación del gemelo digital SEMSE: descubribilidad y telemetría first-party"
domain: "ui"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-core"
risk: "medium"
code_status: "NOT_STARTED"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
verification_scope: "spec:approved-by-owner-2026-12-11;implementation-pending"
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
  - apps/web/app/api/semse/_server.ts
  - apps/web/app/api/semse/ops/llm-metrics/route.ts
  - apps/web/lib/product-intelligence.ts
  - apps/api/src/modules/ops/ops.controller.ts
  - apps/api/src/infrastructure/llm/metrics/provider-metrics.store.ts
  - apps/api/src/modules/product-intelligence/product-intelligence.controller.ts
  - packages/schemas/src/product-events.schema.ts
  - packages/schemas/src/digital-twin-telemetry.schema.ts
  - packages/product-events/src/index.ts
  - docs/specs/platform/product-intelligence.spec.md
  - docs/specs/ui/ecosystem-digital-twin-3d.spec.md
related_tests:
  - tests/e2e-semse/semse-digital-twin.spec.ts
related_endpoints:
  - "POST /v1/ops/twin/events"
  - "GET /v1/ops/twin/metrics"
  - "POST /api/semse/ops/twin-events"
  - "GET /api/semse/ops/twin-metrics"
related_events:
  - map_view
  - view_switch
  - flow_play
  - webgl_fallback
related_agents: []
last_verified: ""
date: "2026-11-28"
author: "Kimi"
spec_index: "docs/SPEC_INDEX.md"
---

# Spec: Activación del gemelo digital SEMSE: descubribilidad y telemetría first-party

> Estado de autorización: el owner promovió este spec a `APPROVED` el
> 2026-12-11. La implementación debe ceñirse a este alcance y empezar por los
> tests del §9 en rojo. Las decisiones de diseño recogidas aquí (enlace en
> footer público, contadores first-party anónimos, panel dentro de
> `/admin/consciousness`) fueron delegadas por el owner el 2026-11-28.

## 1. Problema y resultado

**Para quién:** visitantes públicos de la landing (descubrimiento) y el equipo
operativo de SEMSE (decisión con datos).

**Problema:** el gemelo digital `/semse-consciousness-map` está fusionado
(#1157) y desplegado en producción desde el 2026-11-19, pero no está enlazado
desde ningún componente de la aplicación ni incluido en `app/sitemap.ts`:
está publicado por topología, no por decisión. El mapa tampoco tiene
instrumentación propia ni una señal operativa que permita decidir su futuro
con evidencia.

El repositorio **sí** contiene la infraestructura `platform.product-intelligence`
(APPROVED): SDK `@semse/product-events`, cliente `trackProductEvent`, ingesta
`POST /v1/product-intelligence/ingest` y persistencia Prisma. Esa canalización
requiere `sessionId` y `anonymousId`, usa `sessionStorage`/`localStorage` y
guarda eventos y sesiones; por tanto no satisface las restricciones delegadas
para este incremento: sin identificadores, sin almacenamiento del navegador y
sin base de datos. El hueco a resolver no es la ausencia de analítica en el
repo, sino la falta de una señal mínima, agregada y efímera para este mapa.

**Resultado esperado:** la página es descubrible desde el footer público y por
buscadores vía sitemap; cuatro eventos clave del mapa se cuentan de forma
agregada, anónima y first-party; y un admin ve esos contadores dentro de
`/admin/consciousness`. Con esa señal el owner puede decidir mantener,
promocionar o retirar el gemelo con datos reales.

## 2. Alcance

### Incluido

- Enlace «Gemelo digital» en la columna «Plataforma» de `LandingFooter`,
  apuntando a `/semse-consciousness-map`.
- Entrada de `/semse-consciousness-map` en `apps/web/app/sitemap.ts`.
- Contrato Zod estricto y allowlist cerrada en `@semse/schemas` para cuatro
  eventos (`map_view`, `view_switch`, `flow_play`, `webgl_fallback`), consumido
  tanto por web como por API. No se amplía `PRODUCT_EVENT_ALLOWLIST` ni se
  reutiliza el SDK con sesiones de `@semse/product-events`.
- Endpoint de ingesta público `POST /v1/ops/twin/events`, sin autenticación y
  sin identificadores de cliente o sesión. El payload no admite IP, user-agent,
  session id ni fingerprint. El rate limit por origen procesa la IP sólo como
  clave técnica efímera en memoria; nunca la incorpora a telemetría, respuesta,
  logs o persistencia.
- Store de contadores en memoria `TwinTelemetryStore` siguiendo el patrón del
  `ProviderMetricsStore` existente: totales por evento y `since` (arranque del
  proceso). Sin base de datos. Los buckets del rate limit tienen expiración y
  capacidad acotada.
- Endpoint de lectura `GET /v1/ops/twin/metrics` protegido con
  `ops:dashboard:read`.
- Rutas BFF: `POST /api/semse/ops/twin-events` (pública; valida contrato,
  `Content-Type`, `Origin` y Fetch Metadata antes de reenviar; no reenvía
  cookies, autorización ni identidad) y `GET /api/semse/ops/twin-metrics`
  mediante `fetchSemseDataForAuthenticatedRequest`, sin fallback a la
  identidad estática del servidor.
- Emisión de eventos desde el cliente del mapa: `map_view` una vez por entrada
  a la página, con deduplicación por instancia montada para absorber
  StrictMode; `view_switch` al alternar 3D/2D/lista; `flow_play` al reproducir
  un flujo de valor; `webgl_fallback` cuando la vista 3D no está disponible y
  se sirve el fallback.
- Sección «Gemelo digital — señales de uso» dentro de `/admin/consciousness`
  (sin ruta admin nueva), con estados loading/empty/ready/error y la fecha
  `since` visible. Los totales son eventos, no visitantes únicos ni sesiones.
- Tests: unitarios de contrato, contadores y rate limit; contrato API/BFF
  (400/401/403/429), estados UI, presencia del enlace y de la entrada de
  sitemap, y E2E real del recorrido footer → mapa → contador.

### Fuera de alcance

- Analítica de terceros (PostHog, Google Analytics, Plausible, Umami u otra),
  cookies, banner de consentimiento, fingerprinting, sesiones, funnels,
  retención o cualquier dato personal.
- Persistencia en base de datos: los contadores se reinician en cada
  deploy/restart. Limitación aceptada y declarada; la sección admin muestra
  `since` para no mentir sobre la ventana de medición.
- Cambios en Railway, variables de entorno, DNS, TLS o dominios propios.
- Modificar la visualización o los datos del gemelo (eso pertenece a
  `ui.ecosystem-digital-twin-3d`).
- Autenticar la ruta pública del mapa: permanece pública.
- SEO activo, campañas, cambios en `robots.ts` o en la landing fuera del
  enlace del footer.
- Reset o borrado de contadores vía API: no existe operación de escritura
  administrativa en este incremento.
- Modificar `@semse/product-events`, `apps/web/lib/product-intelligence.ts`,
  `apps/api/src/modules/product-intelligence/`, sus flags, consentimiento,
  persistencia o tests. Tampoco se corrige aquí su cobertura en el CI principal.
- Remediar los demás hallazgos de la auditoría estática (auth, pagos, liens,
  IA, E2E general, readiness de plataforma u otros dominios): requieren specs
  de remediación separadas; este documento sólo endurece sus propios gates.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Visitante anónimo | Ninguno (endpoint público de telemetría) | Sin tenant; contador del proceso API que recibe el evento | Emitir eventos de la allowlist | Leer métricas, enviar eventos fuera de la allowlist, identificar o seguir a personas |
| Operador admin autenticado | `ops:dashboard:read` existente | El que ya aplica al resto de `/v1/ops/*` | Leer los contadores agregados vía BFF | Resetear contadores (no hay API), ver datos por individuo (no existen) |

- Tenant boundary: los contadores no tienen tenant y viven por proceso API. La
  señal inicial sólo puede presentarse como total de la instancia cuando hay
  una única réplica; con varias réplicas no se suman ni se presentan como
  globales, y la activación permanece `INACTIVE` hasta resolver persistencia o
  agregación en otro spec. La lectura usa el mismo guard que las demás rutas ops.
- Ownership/resource policy: sin recursos de dominio; no hay ownership nuevo.
- Step-up o aprobación humana: no aplica a lectura de contadores agregados.
- Datos `privacyCritical`: el payload sólo acepta el nombre del evento y,
  opcionalmente, la vista (`3d`/`2d`/`list`). No se captura ni persiste PII como
  telemetría. La IP se procesa exclusivamente para rate limiting, con buckets
  efímeros y acotados; nunca se devuelve, se loguea o se almacena en DB.
- Requisitos de auditoría: la ingesta no escribe `audit_log` (no hay actor
  autenticado). El abuso se mitiga con allowlist + rate limit + validación de
  origen; los contadores no alimentan decisiones financieras ni de seguridad.

## 4. Escenarios y criterios de aceptación

### P1 — Descubrimiento desde la landing

```gherkin
DADO la landing pública desplegada
CUANDO un visitante llega al footer
ENTONCES ve el enlace «Gemelo digital» en la columna «Plataforma»
Y al pulsarlo navega a /semse-consciousness-map
Y el montaje del mapa registra exactamente un map_view por carga de página
```

Criterios:

- El enlace es un `Link` más de `FOOTER_COLS`; no altera otros enlaces ni el
  layout del footer.
- `GET /sitemap.xml` incluye la URL `/semse-consciousness-map` con el `base`
  ya usado por el archivo.

### P1 — Señal visible para operaciones

```gherkin
DADO un admin autenticado con ops:dashboard:read
CUANDO abre /admin/consciousness
ENTONCES ve la sección «Gemelo digital — señales de uso»
Y los totales de map_view, view_switch, flow_play y webgl_fallback
Y la fecha/hora desde la que se cuentan (since)
```

### P2 — Ingesta robusta y anónima

```gherkin
DADO el endpoint público de ingesta
CUANDO llega un evento fuera de la allowlist o meta inválida
ENTONCES responde 400 y los contadores no cambian
CUANDO un mismo origen excede el ritmo permitido
ENTONCES responde 429 y los contadores no cambian
```

Casos borde:

- [ ] Doble efecto por React StrictMode: una guardia por instancia montada de
  página/componente emite un único `map_view`. Una guardia global en módulo no
  es válida: salir y volver mediante navegación SPA debe registrar una nueva
  entrada. No se usan identificadores.
- [ ] Lectura de métricas sin sesión → 401; con sesión pero sin
  `ops:dashboard:read` → 403, tanto en API como a través del BFF. Una sesión
  ausente o inválida nunca se convierte en la identidad estática del servidor.
- [ ] POST cross-site: `Origin` presente debe coincidir con el origen público
  esperado y `Sec-Fetch-Site: cross-site` se rechaza con 403; no se reenvían
  cookies, autorización ni identidad. La ausencia de estas cabeceras en clientes
  no navegador no convierte la validación en autenticación.
- [ ] Contadores en cero: la sección muestra estado empty honesto, nunca
  números inventados.
- [ ] Deploy/restart reinicia contadores: `since` visible evita interpretar la
  ventana incorrectamente; no se exportan cifras como históricas.
- [ ] Más de una réplica API: no hay agregación implícita; la señal no se
  presenta como global ni permite cerrar la activación.

## 5. Contratos

### API — `POST /v1/ops/twin/events`

```yaml
auth: none
permissions: []
content_type: application/json
input_schema:
  event: "map_view | view_switch | flow_play | webgl_fallback"
  meta:
    view: "3d | 2d | list" # opcional; sólo view_switch/webgl_fallback
  unknown_fields: reject # objeto y meta estrictos; 400 determinista
output_schema:
  accepted: boolean
rate_limit:
  limit: 30 eventos por origen
  window: 60 segundos
  storage: memoria del proceso; máximo 10000 buckets con caducidad y purga
  origin: IP directa; IP reenviada por BFF sólo si acredita bootstrap token
errors:
  400: JSON/content-type inválido, evento fuera de allowlist, meta o campos extra
  429: rate limit excedido o capacidad de buckets agotada; no incrementa contadores
effects:
  audit_log: none
  domain_event: none
  sse: none
  payment_governance: none
  storage: contadores en memoria; el payload nunca se persiste ni se loguea
```

El origen se resuelve con el patrón existente de clientes anónimos: la BFF usa
`trustedClientHeaders(request)` y la API sólo acepta la IP reenviada cuando el
bootstrap token acredita al proxy. Una cabecera de IP enviada directamente por
un cliente no es confiable. La IP no forma parte del contrato de evento.

### API — `GET /v1/ops/twin/metrics`

```yaml
auth: required
permissions: [ops:dashboard:read]
output_schema:
  since: string # ISO-8601, arranque del proceso API
  totals:
    map_view: number
    view_switch: number
    flow_play: number
    webgl_fallback: number
errors:
  401: sin sesión
  403: sin ops:dashboard:read
effects:
  writes: none
```

### BFF (web)

```yaml
POST /api/semse/ops/twin-events:
  público; exige application/json y valida con el schema estricto de
  @semse/schemas antes de reenviar a POST /v1/ops/twin/events
  csrf_defense:
    Origin: si está presente, debe coincidir con request.nextUrl.origin
    Sec-Fetch-Site: cross-site se rechaza con 403
  forwarding:
    permitido: content-type y trustedClientHeaders(request)
    prohibido: Cookie, Authorization, identidad x-semse-*, sesión y payload extra
  upstream_errors: conserva 400/429/5xx; no los convierte en éxito
GET /api/semse/ops/twin-metrics:
  fetchSemseDataForAuthenticatedRequest("/v1/ops/twin/metrics", request)
  missing_or_invalid_session: 401
  missing_permission: 403
  forbidden: fallback a identidad estática del servidor
```

El POST no tiene efectos sobre una cuenta ni estado de sesión; Origin/Fetch
Metadata son defensa en profundidad contra abuso cross-site, no un mecanismo de
identidad. La validación no sustituye al rate limit de API.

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
required_behavior:
  - la sección muestra since junto a los totales
  - contadores en cero renderizan empty, no cifras falsas
  - el mapa público no muestra UI nueva; la telemetría es invisible
```

### Agente/Prometeo

No aplica: no se añaden tools, prompts, agentes ni citas.

## 6. FSM, eventos y reconstrucción

- Estado/FSM afectado: ninguno de dominio.
- Invariantes: `docs/foundation/DOMAIN_INVARIANTS.md` sin cambios.
- Eventos declarados: los cuatro nombres de la allowlist son telemetría de
  producto agregada, NO eventos de dominio; no se añaden a
  `docs/foundation/EVENT_CATALOG.md`, no usan outbox ni consumidores.
- Replay/rebuild: los contadores se reconstruyen desde cero en cada arranque;
  no son fuente de verdad de nada.
- DLQ/compensación: no aplica.

## 7. Datos y migración

- Modelos Prisma: ninguno. `migration_status: NOT_APPLICABLE`.
- Migración, expand/contract, backfill, drift: no aplican.
- Compatibilidad hacia atrás: la página del mapa, el footer y el sitemap
  actuales siguen funcionando si la ingesta falla (fire-and-forget con
  degradación silenciosa en el cliente).
- Rollback de código: revertir el PR retira enlace, sitemap, endpoints y
  sección admin sin tocar datos.
- Rollback/forward-fix de datos: no aplica (no hay datos persistidos).

## 8. Observabilidad, despliegue y activación

- Métricas/SLO: los propios contadores son la métrica. La ingesta no añade
  consultas a DB ni llamadas externas; el rate limit acota el coste por origen.
- Logs/traces/correlation: los existentes del BFF/API. Ni el payload de eventos
  ni la IP usada por el rate limit se escriben en logs.
- Health/readiness: sin cambios. Un workflow `success`, un deploy terminado o
  liveness `200` prueban ejecución/disponibilidad parcial, **no** que el cambio
  esté servido ni que el recorrido funcione.
- Feature flags/allowlists: sin flag; la activación ES el despliegue del
  enlace. La allowlist de eventos vive en `@semse/schemas` y la consumen web/API.
- Topología: la señal inicial presupone una única réplica API. Si hay varias,
  los contadores permanecen fragmentados por proceso y la activación no puede
  cerrarse como señal global; persistencia/agregación queda fuera de alcance.
- Plan de canary: no aplica a un enlace y contadores anónimos; la verificación
  de producción se lista abajo.
- Evidencia de producción requerida tras el deploy, obtenida por observación
  directa con URL, timestamp y SHA desplegado; ningún run de Actions sustituye
  estas comprobaciones:
  1. HTML servido de la landing contiene «Gemelo digital» y el enlace real a
     `/semse-consciousness-map`; al navegar, la ruta responde y el mapa queda
     listo, sin errores de consola o red que impidan el recorrido.
  2. Respuesta HTTP real de `/sitemap.xml`, no sólo el resultado de un build,
     contiene la URL absoluta esperada del mapa.
  3. Con una sesión admin real se lee el total inicial; una visita real desde
     el footer produce exactamente un `map_view`; `/admin/consciousness`
     muestra el incremento y su `since`. No valen fixtures, eventos sintéticos
     de prueba ni capturas de un entorno distinto.
  4. La evidencia registra la topología de una réplica o declara la limitación;
     si no puede confirmarse, no se promueve a `VERIFIED` ni se afirma que el
     total es global.
- Cualquier fallo de readiness, un skip del recorrido o la ausencia de una de
  esas observaciones deja la evidencia incompleta aunque todos los workflows
  estén verdes.
- Señal de rollback: enlace roto en producción, contadores con valores
  absurdos por abuso, o regresión en la landing o en el mapa → revert del PR.
- Owner operativo: `semse-core`.

## 9. Tests requeridos

- [ ] Unitarios del contrato compartido y del store: incremento por evento,
  `since`, rechazo de evento desconocido, campos extra y `meta` inválida;
  ventana de 30/60 s, expiración, purga y capacidad máxima del rate limit.
- [ ] Contrato API: 400 con JSON/content-type/evento inválido; 429 al exceder
  el ritmo o la capacidad, sin incrementar contadores. La IP reenviada sin
  bootstrap token no cambia el bucket confiable.
- [ ] Contrato BFF POST: no reenvía Cookie, Authorization, identidad ni datos
  extra; valida `Origin`/`Sec-Fetch-Site`; propaga 400/429/5xx sin falso éxito.
- [ ] Permiso denegado en API **y BFF**: `GET /v1/ops/twin/metrics` y
  `/api/semse/ops/twin-metrics` sin sesión → 401, y con rol sin
  `ops:dashboard:read` → 403. Se prueba expresamente que no hay fallback admin.
- [ ] UI: sección admin en loading/empty/ready/error; enlace presente en el
  footer; StrictMode emite un único `map_view`; salir y volver por SPA emite
  exactamente uno nuevo; los contadores no se describen como usuarios únicos.
- [ ] Sitemap: la ruta aparece en la salida de `app/sitemap.ts`.
- [ ] E2E `footer → mapa → contador` en `tests/e2e-semse/` y ejecutado con
  `pnpm test:e2e:semse` contra web + API reales y sesión admin de la suite
  autenticada. Lee el total inicial, navega desde el footer y verifica en el
  panel el incremento de exactamente uno y el `since` correspondiente.
- [ ] Ese E2E no usa servidor estático, `page.route` para los endpoints twin,
  fixture de métricas ni credenciales de fixture presentadas como producción.
  Un skip por 502/503, runtime ausente o cualquier otra condición es **FAIL /
  evidencia insuficiente**, nunca PASS. El reporte JSON debe mostrar el test
  como ejecutado y `passed`; un workflow verde con el test skipped no cierra el
  gate.
- [ ] Smoke autenticado en producción tras el deploy mediante observación
  directa (ver evidencia §8), sin inferir el resultado desde workflows.

## 10. Mapa de implementación

### API

- `apps/api/src/modules/ops/twin-telemetry.store.ts` (nuevo): contadores y
  rate limit acotado en memoria, patrón `ProviderMetricsStore`
  (`apps/api/src/infrastructure/llm/metrics/provider-metrics.store.ts`).
- `apps/api/src/modules/ops/ops.controller.ts` (o controlador nuevo en el mismo
  módulo): `POST /v1/ops/twin/events` público mediante el decorador `Public`
  existente y `GET /v1/ops/twin/metrics` con `ops:dashboard:read`.
- `apps/api/src/modules/ops/ops.module.ts`: registro del store si se crea como
  provider; sin nuevas dependencias externas.

### Web

- `apps/web/components/landing/landing-footer.tsx`: enlace en `FOOTER_COLS` ›
  «Plataforma».
- `apps/web/app/sitemap.ts`: entrada nueva con el `base` existente.
- `apps/web/app/api/semse/ops/twin-events/route.ts` (nuevo): ingesta pública
  validada, defensa Origin/Fetch Metadata y `trustedClientHeaders`; nunca usa
  el resolvedor de identidad autenticada ni reenvía cookies.
- `apps/web/app/api/semse/ops/twin-metrics/route.ts` (nuevo): proxy mediante
  `fetchSemseDataForAuthenticatedRequest`; toma `llm-metrics/route.ts` sólo
  como referencia de forma de ruta, no de fallback de identidad.
- `apps/web/app/semse-api.ts`: `fetchTwinMetrics()`.
- `apps/web/lib/digital-twin/telemetry.ts` (nuevo): emisión fire-and-forget y
  dedupe por instancia montada; importa contrato/allowlist de `@semse/schemas`.
- `apps/web/components/semse/digital-twin/SemseDigitalTwin.tsx`,
  `SemseDigitalTwin2D.tsx` y controles: puntos de emisión
  (`view_switch`, `flow_play`, `webgl_fallback`).
- `apps/web/app/(app)/admin/consciousness/page.tsx`: sección de señales.

### Worker/Packages/DB

- `packages/schemas/src/digital-twin-telemetry.schema.ts` (nuevo) y export del
  paquete: eventos, schema estricto, tipos y constantes de rate limit comunes.
- Sin cambios en `@semse/product-events` ni en el módulo Product Intelligence.
  Sin Prisma, sin migraciones, sin DB y sin workers.

### Tests

- `packages/schemas/test/` o suite unitaria existente equivalente: contrato
  compartido y allowlist.
- `apps/api/test/twin-telemetry.test.ts` (nuevo): store, API y límites.
- Tests BFF focalizados para ingesta pública y lectura autenticada.
- `tests/e2e-semse/digital-twin-activation.spec.ts` (nuevo): recorrido real
  footer → mapa → contador. No se reutiliza el fixture controlado de
  `semse-digital-twin.spec.ts` para probar métricas.

## 11. Investigación externa y auditoría interna

Fuentes revisadas sobre el snapshot `c1e157b92cc3c2acc695dc822b763bf08372947a`
(2026-11-28):

1. Plausible y Umami sirven sólo como referencia técnica de conteo agregado sin
   cookies ni identificadores persistentes. No se incorpora ningún proveedor ni
   se deriva de sus páginas una conclusión legal universal sobre consentimiento.
2. Next.js App Router: `app/sitemap.ts` es la Metadata Route que publica
   `/sitemap.xml`; deben listarse sólo URLs canónicas e indexables.
3. Precedentes internos: `ProviderMetricsStore` aporta el patrón de estado en
   memoria. `llm-metrics/route.ts` aporta la forma del BFF, pero la lectura twin
   usa `fetchSemseDataForAuthenticatedRequest` para impedir el fallback a una
   identidad estática. `trustedClientHeaders` documenta el reenvío confiable de
   IP para rate limiting de visitantes anónimos.
4. **P2-13 — Product Intelligence existente:** se leyeron
   `packages/product-events/src/index.ts`, `apps/web/lib/product-intelligence.ts`,
   los tres archivos de `apps/api/src/modules/product-intelligence/`,
   `packages/schemas/src/product-events.schema.ts` y
   `docs/specs/platform/product-intelligence.spec.md`. `trackProductEvent` ya se
   usa en otros recorridos (register, login, agro, Sense Vision, publicación y
   agent chat). El SDK tiene redacción, consentimiento, allowlist y batching;
   también exige `sessionId`/`anonymousId`, usa storage del navegador y persiste
   sesiones/eventos mediante Prisma.
5. **Decisión P2-13:** no se reutiliza ese pipeline para este incremento porque
   contradice los límites «sin identificadores, sin storage y sin DB». Se crea
   una señal operativa mínima e independiente, no otro sistema de analítica: un
   schema estricto en `@semse/schemas`, cuatro contadores y una lectura admin.
   No se modifican Product Intelligence, sus flags ni sus modelos. La inclusión
   de sus tests en el CI principal requiere remediación separada.
6. **P1-13 — E2E:** la ejecución debe usar la suite SEMSE autenticada real; un
   skip por 502/503 o runtime ausente invalida la evidencia aunque el workflow
   termine verde (§9).
7. **P2-01 — BFF:** el POST público no reenvía cookies ni identidad y añade
   validación `Content-Type` + `Origin`/Fetch Metadata como defensa en
   profundidad; no se presenta como autenticación ni sustituye rate limit (§5).
8. **P1-14/P2-10/P2-14 — evidencia servida:** workflow success, deploy y
   liveness no prueban activación. Footer HTML, sitemap servido e incremento
   real visible en admin son observaciones obligatorias e independientes (§8).

- Aplicado ahora: corrección del problema §1, reutilización del nivel de
  contratos compartidos, límites de privacidad explícitos, E2E no skippable y
  evidencia directa de producción.
- Backlog: persistencia, agregación entre réplicas y serie temporal diaria, si
  la señal lo justifica; requeriría spec nuevo con migración planificada.
- Descartado: PostHog/GA4 u otros terceros, sesiones sintéticas, heatmaps,
  session replay y reutilizar el SDK Product Intelligence con identificadores.
  Tampoco se añade hash rotativo de IP: la IP sólo se usa transitoriamente en
  el rate limit existente y nunca se convierte en dato de producto.
- Los demás hallazgos P1/P2 de la auditoría pertenecen a otros dominios y deben
  derivarse a specs de remediación separadas; ninguno queda implementado por
  este spec.

## 12. Gates de cierre

- [ ] Spec enlazado por `pnpm spec:index`.
- [x] Auditoría P2-13/P1-13/P2-01/P1-14/P2-10/P2-14 incorporada al diseño;
  hallazgos de otros dominios reservados a specs separadas.
- [x] Spec promovido a `APPROVED` por el owner el 2026-12-11 antes de cualquier código.
- [ ] Spec, plan, tasks, analyze y checklist coherentes.
- [ ] Tests derivados del spec rojos antes de implementar y verdes después.
- [ ] E2E SEMSE autenticado ejecutado y `passed`; skip o runtime 502/503 no
  cuenta como aprobado.
- [ ] `pnpm spec:validate:strict` verde.
- [ ] Migración `NOT_APPLICABLE` confirmada; rollback por revert documentado.
- [ ] CI `PASS` con los tests requeridos realmente ejecutados.
- [ ] PR fusionado y SHA registrado.
- [ ] Deployment terminal `DEPLOYED`.
- [ ] Evidencia de producción §8 capturada por observación directa (footer HTML,
  sitemap servido, contador real y panel), no inferida de workflows/liveness.
- [ ] `production_evidence` y `last_verified` actualizados.
- [ ] Sólo entonces `status: VERIFIED`.
