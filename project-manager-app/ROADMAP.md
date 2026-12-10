# Roadmap maestro de SEMSEproject

**Corte observado:** 2026-12-06 (UTC). GitHub `main` y los últimos despliegues `SUCCESS` de Web, API, Worker y Vision en Railway production registraban `a01becfee1df8d17c230486e6ce98f1e149fdc1d`. Esto confirma procedencia, no salud, activación por organización ni recorridos autenticados.
**Arquitectura:** [`docs/architecture/CURRENT_ARCHITECTURE.md`](docs/architecture/CURRENT_ARCHITECTURE.md)
**Matriz:** [`docs/architecture/IMPLEMENTATION_STATUS_MATRIX.md`](docs/architecture/IMPLEMENTATION_STATUS_MATRIX.md)

El roadmap anterior describia una migracion futura hacia monorepo, API, Prisma y
RBAC. Esas fundaciones ya existen. El programa activo consolida el ecosistema
actual sin reescritura ni renombramiento masivo.

## Corte de ejecución — 2026-09-08

La revisión actual y la secuencia de cierre están en
[`docs/reportes/roadmap_execution_2026-09-08.md`](docs/reportes/roadmap_execution_2026-09-08.md).
Los SHA/deployments de julio citados más abajo son evidencia histórica.

- `main` remoto comprobado: `1863d36c8ebe359abc6feedbafdfe06809133968`.
- Consolidación móvil PR #598 fusionada en `a42600ec` el 2026-09-08 UTC;
  sus builds/canaries/release siguen siendo gates independientes.
- GitHub Actions: run `34296804079`, `startup_failure`, sin jobs ejecutados.
- API pública: `/v1/health` responde `ok` con persistencia Prisma; esto no
  identifica el SHA desplegado ni verifica F4.
- Siguiente gate secuencial: canary autenticado F4. La allowlist habilita
  `tenant_default` con el flag global apagado; no hace falta habilitación global.
  Preflight de lectura preparado en `scripts/mission-control-preflight.mjs`.
- F5–F9 conservan sus dependencias aprobadas; falta evidencia de cierre F4.

## Estado base

- Monorepo pnpm, Next.js, NestJS, Prisma, PostgreSQL, Redis y BullMQ existen.
- Core, Connect, Payments, Trust, AI, Agro, BuildOps, Knowledge e Integrations
  tienen implementacion real en distintos grados.
- Prometeo Runtime P2 está en el código. Su despliegue no se re-verificó en este corte.
- En el **corte histórico del 2026-11-25**, `main` y producción registraban
  `f863b00b`. Incluía
  #1168 (geocerca OPEN-18, servidor), #1172 (clientes web y móvil), #1185
  (agro/visión), #1186 (contratos de cierre F1/F2/F4) y #1187 (contexto de
  AgentRun). `114cb9ca` sigue siendo el ancestro de julio que contiene F3
  (`f1234291`). La tabla Railway del 2026-10-03 (`3d9743d4`, proyecto
  `SEMSEproject`) es histórica.
- `apps/mobile` es una app Expo del monorepo (SDK 57, ver el programa de
  consolidación más abajo). No está retirada.
- F1-D y el código de Product Intelligence, incluida la agregación PI-07, están
  en `main`. Los switches del Event Backbone no se releyeron en Railway; el
  código de la proyección F3 exige flag `true` y allowlist. Eso no cierra F1-F.
- El programa F3-F9 está gobernado por
  `docs/specs/platform/production-convergence-program.spec.md`.

## Prioridades de trazabilidad y verificación (propuestas)

Estas prioridades complementan F0–F10 y no autorizan implementación,
activación, cambios de alcance ni nuevos dominios. La concordancia del
índice 00–22 se revisa en el [PR #1235](https://github.com/Semse-projet/project-manager-app/pull/1235).
La topología conceptual ampliada puede enriquecer el mapa, pero sigue en
evaluación y no reemplaza los nueve dominios aprobados.

| Prioridad | Recorrido o capacidad | Estado y siguiente evidencia |
| --- | --- | --- |
| P0 | Estado verificable | Separar spec, código, CI, merge, deploy, activación y prueba funcional. Reconciliar las fichas de Vision y liberación de pagos con el código parcial; no promover su estado sin evidencia. |
| P1 | Cliente → Marketplace → BuildOps → hito → evidencia → decisión | Falta la prueba integral en QA autorizado con una obra sintética: solicitud, estimación, publicación, selección, traspaso, evidencia, aprobación y explicación del bloqueo. El [PR #1232](https://github.com/Semse-projet/project-manager-app/pull/1232) aporta correcciones de presentación, no esa prueba. |
| P1 | Campo → parte diario | El [piloto #1234](https://github.com/Semse-projet/project-manager-app/pull/1234) pasó el [job dedicado](https://github.com/Semse-projet/project-manager-app/actions/runs/47598897967/job/145926264832) para el HEAD `dd087ca` en CI aislado. Se publicó el parte, pero la tarea y la nota de evidencia no quedaron reflejadas y la obra se preparó con un fixture. No acredita alta de cliente, aprobación de hito ni producción. |
| P1 | Time Tracker → conciliación | [v0.24 APPROVED](docs/specs/labor/weekly-reconciliation.spec.md); la ficha conserva `NOT_STARTED`. Respetar el gate del Plan 13, el lector autorizado y el alcance de la evidencia. Sin importar horas reales. |
| P1 | Sense Vision → biblioteca → diccionario | [Spec del MVP](docs/specs/vision/sense-vision-field-library.spec.md) y código parcial. Verificar experiencia autenticada, persistencia y límites por rol y dispositivo. |
| P1 | Smart Intake → Cost Engineering | [Motor unificado v0.3](docs/specs/api/cost-engine.spec.md) en `DRAFT` aunque el documento esté fusionado. Distinguir preview, estimación respaldada, calibración y cobertura por oficio. No activar el motor ni cambiar precios. |
| P1 | Decisión de hito → pagos | [Comando de liberación](docs/specs/payments/escrow-release-command.spec.md) con código parcial y cierre no demostrado. Verificar bloqueo, reconciliación y reversos en sandbox autorizado; sin fondos reales ni inferir autorización jurídica. |
| P2 | Evidence Vault, Node Layer y Omniverse | Cruzar [CAP-0](docs/specs/evidence/field-memory-capture-session.spec.md), [gobierno de memoria](docs/specs/knowledge/agent-memory-governance.spec.md) y [adaptador en REVIEW](docs/specs/prometeo/omniverse-adapter.spec.md). No confundir Omniverse con Mission Control/F4 ni introducir capas sin decisión y spec. |

Identidad y roles, Trust y cumplimiento, Integraciones, Agro y seguridad
se reflejan en criterios transversales o recorridos propios. Auditorías,
informes, monetización y asesoría jurídica son fuentes o dependencias, no
pruebas de funcionalidad ni autorización de lanzamiento.

Para cerrar una fila, registrar rol y ámbito, entorno, SHA, resultado
esperado, observado y enlace a la evidencia. Consultar el
[índice SDD](docs/SPEC_INDEX.md) y la
[matriz de implementación](docs/architecture/IMPLEMENTATION_STATUS_MATRIX.md).
Un run histórico no valida otra versión.

## F0 — Sincronizar la verdad (COMPLETADO; REVALIDADO 2026-07-28)

Entregables:

- arquitectura vigente canónica;
- contexto operativo para agentes;
- matriz implementado/parcial/pendiente;
- roadmap F0-F9;
- documentos historicos marcados como supersedidos;
- snapshot de `main` frente a produccion.

Gate de salida:

- ningun documento canónico afirma que el repo carece de API/DB/monorepo;
- Prometeo P2 aparece como desplegado;
- cada sistema transversal distingue estado real de arquitectura objetivo.
- la línea base mantiene 98 specs y `spec:validate:strict` reporta 0 errores y
  0 warnings;
- el snapshot registra por separado `main`, checkout local, CI, deploy,
  endpoints y configuracion no verificable.

## F1 — Event Backbone (F1-A..F1-E EN MAIN; F1-F CIERRE TRANSVERSAL PENDIENTE)

Contrato ejecutable:

- [`docs/specs/platform/event-backbone.spec.md`](docs/specs/platform/event-backbone.spec.md)
- [`docs/specs/platform/event-backbone.plan.md`](docs/specs/platform/event-backbone.plan.md)
- [`docs/specs/platform/event-backbone.tasks.md`](docs/specs/platform/event-backbone.tasks.md)
- [`docs/architecture/ADR-022-transactional-outbox-bullmq.md`](docs/architecture/ADR-022-transactional-outbox-bullmq.md)

Objetivo: introducir entrega durable sin reemplazar de golpe el bus actual.

Entregables:

- envelope `SemseDomainEvent` v2;
- catalogo versionado y schemas Zod/JSON Schema;
- correlation, causation, idempotency, actor y trace context;
- modelo outbox y dispatcher;
- ingress BullMQ;
- consumer idempotente;
- retry, DLQ, replay y metricas de lag;
- primer slice vertical end-to-end.

Slice recomendado: `evidence.submitted -> review -> milestone readiness`, sin
activar liberacion monetaria automatica.

Estado del corte:

- F1-A: contratos v2 y migracion aditiva, completado;
- F1-B: producer atomico `Evidence + outbox`, completado;
- F1-C: dispatcher con leases e ingreso BullMQ, completado;
- F1-D: worker y consumer `evidence-readiness.v1` idempotente, completado;
- F1-E: outbox list/delivery/replay, RBAC (`domain-events:read`/`domain-events:replay`
  + `OPS_ADMIN`), redaccion y trace extendido, completado en `main`
  (PR #354, #355; reporte `docs/reportes/F1E_OPS_DLQ_REPLAY_2026-07-19.md`);
- F1-F: los switches y allowlists se ejercitaron mediante el canary F3, pero el
  canary/SLO transversal y el cierre global F1 siguen pendientes.
- receipt y efecto se confirman en la misma transaccion;
- duplicados, crash/retry, no-op sin milestone y dead letter fueron probados
  contra PostgreSQL y Redis reales;
- `Milestone.status`, `paymentReadiness` y Payments no son mutados.

El código F1-D/F1-E está en `main` y viaja en el SHA desplegado `f863b00b`.
Eso no verifica la fase: la allowlist y el canary F1-F no se ejecutaron en
producción. No se declara el backbone globalmente cerrado.

Verificación local 2026-11-24 (no cierra F1-F): el read-through de jobs/bids
sigue implementado y apagado por `SEMSE_JOBS_PROJECTION_READTHROUGH_ENABLED`.
Los tests de API cubren el fallback, el salto de la proyección para PRO/WORKER
y la función de muestreo `diffJobReadthroughSamples`. El canary de producción y el SLO
sostenido siguen en `docs/runbooks/F1F_EVENT_BACKBONE_CANARY.md` y
`docs/runbooks/JOBS_BIDS_PROJECTION_CANARY.md`. Ese runbook de F1 ya no pide
reemplazar el allowlist compartido.

Gate de salida:

- business write + outbox se confirman atomicamente;
- replay no duplica efectos;
- un fallo llega a DLQ y se recupera desde una operacion auditada;
- compatibilidad con eventos v1 documentada.

## Programa transversal — Proyección de Jobs y Bids (sub-slice de F1)

> Asignación de fase (2026-10-11): se trata como **sub-slice de F1 (Event
> Backbone)**, no como F11. Reutiliza el mismo outbox, dispatcher y SLO de F1;
> numerarlo aparte queda a criterio del owner del roadmap.

Contrato ejecutable:

- [`docs/specs/operations/jobs-bids-event-projection.spec.md`](docs/specs/operations/jobs-bids-event-projection.spec.md) (`IMPLEMENTED`)
- [`docs/runbooks/JOBS_BIDS_PROJECTION_CANARY.md`](docs/runbooks/JOBS_BIDS_PROJECTION_CANARY.md)

Estado al 2026-10-11:

- código mergeado (`fcff15ff`) y desplegado; los productores de jobs y bids ya
  publican `job.*`/`bid.*` al outbox;
- canary **activado** en producción para `tenant_default`: consumer
  `jobs-bids-projection.v1` y los 5 tipos de evento en las allowlists,
  proyección y persistencia ON, **read-through OFF** (Prometeo sigue leyendo
  jobs como antes);
- **no verificado todavía:** falta un evento real de job/bid en el tenant canario,
  el estado por consumer vía `/deliveries` (ruta de BFF en PR #865) y la
  ventana de observación con el SLO de F1;
- `PaymentEscrow`, `Milestone` y `Contract` no deben cambiar por efecto del
  consumer: se confirma contra la base real durante el canary.

Gate de salida: checklist de cierre del runbook, sin promoción global ni
activación del read-through antes de una ventana sostenida.

## Programa transversal — Product Intelligence

PI observa la experiencia sin mezclar `ProductEvent` con `DomainEvent` y sin
aplicar cambios automaticos.

- PI-00..PI-04: spec, guard Prisma, SDK, modelos, ingesta y retencion,
  completados;
- PI-05: instrumentacion auth/registro/wizard y funnel admin, completado;
- PI-06: funnel economico derivado de Job/Bid/Contract/PaymentEscrow,
  completado;
- PI-07..PI-10: Friction Engine, anomaly signals y Observer
  `experienceHealth`, completados (PR #322, merge commit ancestro
  confirmado de `origin/main`, 2026-07-17);
- PI-11.2: auditoría de privacidad en producción, aprobada — batch
  adversario 100% redactado, 0 PII persistido, E2E navegador→BFF→API→Postgres
  verificado (PR #326, 2026-07-17). Programa PI-00..PI-11 declarado
  completo documentalmente en #326.

El código PI-00..PI-10 está desplegado (ancestro de `origin/main`). Según
PR #326, `PRODUCT_INTELLIGENCE_ENABLED` y
`NEXT_PUBLIC_PRODUCT_INTELLIGENCE_ENABLED` están activas y los 3 servicios
reportaron `SUCCESS`; esta pasada no re-verificó esas variables en runtime de
forma independiente.

## Programa transversal — Consolidación Cognitiva (ADR-023)

Reconcilia el vocabulario de una propuesta de arquitectura agéntica externa
(Business Kernel, Prometeo Core, Agent Runtime, Model Gateway, etc.) contra
el código y la taxonomía ya vigentes, sin renombrar ni reordenar F0-F9.

Contrato: [`docs/architecture/ADR-023-sense-agentic-architecture-v1.md`](docs/architecture/ADR-023-sense-agentic-architecture-v1.md)
(`ACCEPTED`).

- `SPEC-GTW-001` (unificación del Model Gateway) y `SPEC-GTW-002`
  (cache-control declarativo): escritos, `DRAFT`, precede/child spec de F7.
- `SPEC-AGT-003` (retrieval de `AgentDecision` vía Prometeo): escrito,
  `DRAFT`, child spec de F8.
- `SPEC-AGT-004` (`ToolResult` multimodal tipado): escrito, `DRAFT`, child
  spec de F7.
- `SPEC-INT-001` (CLI Agent Adapter + MCP Gateway externo): retirado — ya
  cubierto por `packages/agents/src/developer-runtime.ts` y por
  `ADR-024-browser-agent-obscura.md` §12 (pendiente de revisión humana, no
  de spec nuevo).

Los cuatro specs escritos siguen `DRAFT`, pendientes de sign-off humano
antes de `APPROVED` y de seguir el flujo `/speckit.plan` → `/speckit.tasks`
→ `/speckit.implement`.

## Programa transversal — Prometeo OS: Identidad Universal y Orquestación Externa

Alinea el roadmap con la síntesis de producto en
[`docs/vision/VISION_PROMETEO_OS_2026.md`](docs/vision/VISION_PROMETEO_OS_2026.md):
Prometeo como orquestador conversacional multicanal, identidad de usuario
con múltiples capacidades por proyecto, y evaluación (no activación) de
orquestación de herramientas externas vía MCP. No reordena ni renombra
F0-F9. Outline previo:
[`docs/reportes/planning/plan_alineacion_prometeo_os_roadmap_sdd_2026-08-03.md`](docs/reportes/planning/plan_alineacion_prometeo_os_roadmap_sdd_2026-08-03.md).

Dependencias explícitas:

- **F2** (Prometeo Tool Registry gobernado) — la orquestación de
  herramientas externas, si se aprueba, se conecta al mecanismo de
  policy/audit/approval que F2 ya construyó; no se levanta un mecanismo
  paralelo.
- **F7** (Prometeo Multimodal) — sigue siendo dueño de voz/cámara/video
  nativos; este programa los consume, no los duplica.
- **Sin dependencia hacia F0** — F0 ya cerró (sincronizar la verdad
  documental) y no tiene relación temática con identidad. El cambio de
  identidad multi-rol se referencia contra el módulo Core
  (`Membership`/`Role`, `packages/db/prisma/schema.prisma`), no contra una
  fase F.

Specs nuevos (todos `DRAFT`, pendientes de creación y de sign-off humano
antes de `APPROVED`):

- `docs/specs/core/universal-identity-multi-role.spec.md` — una cuenta,
  múltiples capacidades por proyecto. El schema (`Membership` con PK
  compuesta `[userId, orgId, roleId]`) ya lo permite a nivel de datos; el
  spec cubre el cambio de producto/UX, no de schema.
- `docs/specs/core/originador-referral-program.spec.md` — rol
  originador/facilitador con recompensa atada a hitos verificables (no a
  publicar). `risk: critical` por el gate §7 "Economía" de
  `docs/SDD_GOVERNANCE.md`.
- `docs/architecture/ADR-025-mcp-external-tool-gateway.md` — decisión
  formal, en estado de propuesta, de si/cómo reabrir `SPEC-INT-001`
  (retirado más arriba). No es alcance activo hasta que se apruebe.

## Programa transversal — Consolidación del producto móvil (`apps/mobile`)

> Iniciativa transversal (2026-09). No reordena F0-F9; consolida el cliente
> móvil del ecosistema actual (Expo SDK 57, React Native) contra el API de
> Railway y `@semse/schemas`, sin reescritura, sin renombrar y sin borrar
> ninguna de las copias/checkouts de origen.

Contrato: [`docs/specs/ui/mobile-product-consolidation.spec.md`](docs/specs/ui/mobile-product-consolidation.spec.md)
(`APPROVED`, `code_status: IN_PROGRESS`, `merge_status: MERGED` desde el
corte 2026-11-24, `risk: high`) + plan/tasks/checklist/analyze +
[`docs/consolidation/MOBILE_SOURCE_REGISTER.md`](docs/consolidation/MOBILE_SOURCE_REGISTER.md).
PR #598 mergeado en `a42600ec` (ancestro de `main`). `package.json` actual:
`expo` `~57.0.34`, `react-native` `0.86.3` (#1181, #1182). El workflow de chequeo móvil está en la raíz del checkout,
`.github/workflows/mobile-checks.yml` (#1166), no dentro de
`project-manager-app/.github`. Esta pasada no re-ejecutó jest, `expo export`
ni EAS.

Entregables al corte (2026-09-07):

- **Capa de sesión** (`ad7cb6f1`): `src/config/environment.ts` + `src/api/client.ts`
  reescrito — una sola conexión, variable pública histórica y canónica,
  validación de origen/rutas absolutas, timeout, **refresh concurrente**
  (una sola renovación compartida), logout que no restaura la sesión previa,
  expiración comunicada al `AuthProvider`. Autoridad (tenant/org/rol) siempre
  del backend vía `GET /v1/auth/me`.
- **Timer offline** (`ad7cb6f1`): `src/timer/localTimer.ts` — modo local sólo
  ante fallo de red, no acepta sesiones remotas imposibles, no da un stop por
  sincronizado sin respuesta; API de pausa/reanudar/entrada manual.
- **Prometeo en móvil** (`ad7cb6f1`): `PrometeoScreen` + `src/api/prometeo.ts`
  → `POST /v1/ai-models/prometeo/chat`; acciones propuestas sujetas a aprobación.
- **Pull-to-refresh del dashboard Admin** (`50045d9e`, portado de
  `Desktop/project-manager-app`).
- **Bump Expo SDK 57** a último patch (57.0.9→57.0.20, RN 0.86.3), `22ce0a06`.
- Verificación: `tsc --noEmit` limpio; **jest 45/45 · 213/213**;
  `expo export` iOS+Android OK; `spec:validate:strict` 119/0; build EAS
  Android `preview` `680386ee` `finished` desde `22ce0a06`.

Hallazgos de inventario:

- **Pagos móvil: no era un gap.** La superficie Worker (`PaymentsScreen`,
  `PayoutMethodScreen`, `api/payments.ts`, `config/stripe.ts`) ya estaba en
  `main@88171003` (PRs #550/#558). El único otro `PaymentsScreen` es del
  spike retirado (PR #439) con credencial hardcodeada — no se recuperó.
- `Desktop/project-manager-app` (HEAD `34143dc9`): de sus cambios móviles sin
  commitear sólo el pull-to-refresh era mejora real; el resto ya está superado
  por la Fase 7 completa de Admin en `main`.

Gates de salida que este corte no cerró:

- **Canary autenticado por rol en device** (iOS/Android) — no se re-verificó
  (spec §8, T-060);
- **Build iOS / cuota EAS** — la nota de 2026-09 decía que el plan Free
  reseteaba el 2026-10-01. No se consultó EAS en este corte;
- **Release de tienda** — no re-verificado. `deploy_status` del spec sigue
  `NOT_DEPLOYED` por eso, no porque #598 siga abierto;
- **Sesiones en vivo (LiveSession)** — el contrato aparte sigue en
  [`docs/consolidation/LIVESESSION_RECOVERY_CONTRACT.md`](docs/consolidation/LIVESESSION_RECOVERY_CONTRACT.md);
  no se auditó aquí si las fases posteriores (#600/#602) cierran ese gate;
- **CI del HEAD** — no se listaron los runs de Actions de `594279af`. El
  hallazgo de agosto que decía “Actions muerto desde 2026-08-19” no describe
  noviembre (ver matriz, hallazgo 9).

## F2 — Prometeo Tool Registry gobernado (código completo en `f863b00b`, fase no verificada en producción — PRs #369/#371/#372; adapters `vision.*` cableados 2026-07-20 salvo `analyze_video`; contrato `adapterPending` en #1186)

Entregables:

- [x] contrato comun de adapters (`invokeReadTool`/`invokeWriteTool` en `PrometeoToolExecutionService`);
- [x] permisos y scopes por tool (`evaluatePrometeoToolPolicy` gatea el 100% de invocaciones, no solo `agents:run:create` — F2-A/B);
- [x] policy/risk/approval consistente (`approvalPolicy`: `none`/`confirm`/`human_required`; `PrometeoProposedAction` + `POST /v1/prometeo/tools/invocations/:id/approve|reject` — F2-C/D);
- [x] resultados estructurados y auditables (`PrometeoToolInvocationAudit` por invocacion; `resultJson`/`auditRef` en cada ejecucion);
- [x] habilitar mutaciones de bajo riesgo gradualmente (6 write tools cableadas: `time_tracker.*`, `agro.create_task` — F2-C);
- [x] gate hibrido de pagos (`payments.propose_release` -> `PaymentsService.release()` real via aprobacion `human_required` de un `OPS_ADMIN` — F2-D);
- [x] completar adapters read declarados: 5 de las 6 tools `vision.*` cableadas a `VisionService` real (`analyze_image`, `compare_before_after`, `detect_material`, `classify_space`, `check_safety`); solo `analyze_video` sigue `adapter_pending` — necesita un pipeline temporal que no existe hoy, tratado como capacidad separada ("Video tool" en la matriz), no como deuda de gobernanza;
- [ ] verification y compensacion explicita (hoy: estado terminal `BLOCKED`/`EXECUTED` + audit trail; no hay un paso de verification/compensacion separado — evaluar si aplica en un incremento futuro). Desde 2026-11-24 una tool `adapterPending` responde 400 `ADAPTER_PENDING` antes de ejecutar o encolar; `analyze_video` sigue fuera de este spec.

Gate de salida:

- [x] ninguna tool declarada aparece como ejecutable sin adapter (`executable: !adapterPending` es real por tool);
- [x] write tools requieren aprobacion cuando corresponde (las 7 tienen `approvalPolicy` != `none`; ninguna se forzo a `none` sin decision de producto);
- [x] cada ejecucion deja `auditRef` y `resultado` reales;
- [ ] "verification status" explicito — no implementado como campo separado, ver nota arriba.

## F3 — Project Lifecycle Projection (VERIFIED EN CANARY)

Contrato ejecutable:

- [`docs/specs/operations/project-lifecycle-projection.spec.md`](docs/specs/operations/project-lifecycle-projection.spec.md)
- [`docs/specs/operations/project-lifecycle-projection.plan.md`](docs/specs/operations/project-lifecycle-projection.plan.md)
- [`docs/specs/operations/project-lifecycle-projection.tasks.md`](docs/specs/operations/project-lifecycle-projection.tasks.md)

Estado del corte:

- spec SDD 2.0 `VERIFIED` con la evidencia de entrega que el propio spec
  registra al 2026-07-31. Esa evidencia de CI, deploy y canary no se
  re-verificó el 2026-11-24;
- código event-driven mergeado en `f1234291`, ancestro de `main@594279af`.
  En código, el cálculo por tenant exige
  `SEMSE_PROJECT_LIFECYCLE_PROJECTION_ENABLED=true` y la allowlist
  `SEMSE_PROJECT_LIFECYCLE_CANARY_TENANT_IDS` (o `*`);
- la reparación PostgreSQL de Evidence (nueve columnas, cero tenant nulo, dos
  FKs, tres índices) es la lectura del 2026-07-31, no re-verificada;
- el 2026-07-31 el cálculo y la persistencia se observaron activos sólo para
  `tenant_default` (no re-verificado desde esa fecha);
- ese canary produjo revisión estable y un snapshot durable con mismatch cero;
- rebuild, evento/consumer, duplicado y replay quedaron verificados entonces:
  5 publicaciones, 5 consumos y cero estados fallidos;
- F3 quedó cerrado para el scope canary de ese corte, no promovido
  globalmente. No repetir “canary activo” sin releer Railway.

Crear un read model por proyecto que responda:

- etapa actual;
- bloqueos;
- responsable de la proxima accion;
- fechas y SLA en riesgo;
- costo, gasto, saldo y forecast;
- evidencia faltante;
- pago retenido;
- trust/risk signals.

Gate de salida: cumplido el 2026-07-31 para `tenant_default`, sin relectura
posterior. F4 ya está mergeado; ver la sección siguiente. Su activación no se
infiere de ese canary.

## F4 — Mission Control 2.0

**Child SDD 2.0 `operations.mission-control-2` está `IMPLEMENTED` /
`merge_status: MERGED` (PR #486, `afb2dccd`, 2026-07-31, ancestro de
`main@f863b00b`). El código está completo y desplegado con ese SHA. La fase
no está verificada en producción. Se enciende solo con
`SEMSE_MISSION_CONTROL_V2_ENABLED=true` o con el tenant en
`SEMSE_MISSION_CONTROL_V2_CANARY_TENANT_IDS`. El spec sigue en
`activation_status: INACTIVE`.**

Contrato ejecutable:

- [`docs/specs/operations/mission-control-2.spec.md`](docs/specs/operations/mission-control-2.spec.md)
- [`docs/specs/operations/mission-control-2.plan.md`](docs/specs/operations/mission-control-2.plan.md)
- [`docs/specs/operations/mission-control-2.tasks.md`](docs/specs/operations/mission-control-2.tasks.md)
- [`docs/specs/operations/mission-control-2.checklist.md`](docs/specs/operations/mission-control-2.checklist.md)

Unificar exceptions y acciones de:

- servicios/deploys;
- events/outbox/DLQ;
- workers/loops;
- misiones y approvals;
- evidence/payments/disputes;
- BuildOps/Agro;
- integrations y observabilidad.

Gate de salida: pause/resume/retry/replay/escalate tienen permisos, motivo,
auditoria y runbook.

Estado mergeado/desplegado al 2026-07-31:

- cola tenant-safe desde signals, outbox/consumers, AgentRuns, approvals, loops,
  incidents, health/Observer y worker queue;
- catálogo versionado de runbooks;
- receipt durable con key/hash/lease y estados terminales;
- adapters gobernados sin absorber autoridad económica ni de Railway;
- migración aditiva aplicada desde cero sobre PostgreSQL efímero;
- BFF/UI exception-first y SSE autenticado sin duplicación tenant→global.

Verificación local 2026-11-24: el canary de `tenant_default` no se re-ejecutó
contra Railway. `activation_status` sigue `INACTIVE`. Los pasos que faltan
(404 de un tenant fuera de la allowlist, y ACK/RESOLVE/ESCALATE con efecto)
están escritos en `docs/runbooks/MISSION_CONTROL_2.md`. No poner
`SEMSE_MISSION_CONTROL_V2_ENABLED=true` para hacer el canary.

## F5 — Shared Economic Ledger

Entregables:

- accounts, entries y balanced lines;
- costos e ingresos normalizados;
- fees, reservas, payables/receivables;
- reversals inmutables;
- reconciliacion y trial balance;
- integracion Payments, BuildOps, Agro y Labor Engine.

Gate de salida: debitos = creditos, replay idempotente y reportes reproducibles.

## F6 — Agenda y Dispatch

Entregables:

- disponibilidad y conflictos;
- visitas, asignacion y rutas;
- reminders y SLA;
- rescheduling/escalation;
- sincronizacion con calendarios externos.

Gate de salida: no double booking, timezones probados y recordatorios
idempotentes.

## F7 — Prometeo Multimodal

Entregables:

- voz, camara, fotos y archivos binarios;
- video intelligence;
- transcripcion y Evidence capture;
- contexto de pantalla;
- streaming, tool cards y approval cards;
- quotas, retention y redaccion.

Gate de salida: lineage de archivos, limites y review humano para decisiones de
alto impacto.

## F8 — Domain Loops

Loops prioritarios:

- proyectos/hitos detenidos;
- evidencia vencida;
- costos fuera de presupuesto;
- pagos sin reconciliar;
- tracker sin sincronizacion;
- inventario critico y seguimiento Agro;
- contratos/licencias/seguros vencidos;
- integraciones caidas;
- drift spec-codigo.

Gate de salida: leases, budgets, max retries, kill switch, dry-run y human review.

## F9 — Production Hardening

Entregables:

- migration gates y rollback;
- backup/restore DB y storage;
- OTel y SLOs de negocio;
- rate limits, secret rotation y incident response;
- canary, load tests y DR drills;
- compliance y retencion verificables.

Gate de salida: RPO/RTO demostrados, runbooks operables y journeys criticos
estables durante canary.

## F10 — Identidad Universal y Orquestacion Externa

> Iniciativa transversal nueva (2026-08). No reordena F0-F9; depende de F2 y
> F7 y extiende Core/Identity (F0). Origen:
> [`docs/vision/VISION_PROMETEO_OS_2026.md`](docs/vision/VISION_PROMETEO_OS_2026.md).

Contrato ejecutable:

- [`docs/specs/core/universal-identity-multi-role.spec.md`](docs/specs/core/universal-identity-multi-role.spec.md) — `APPROVED` 2026-08-04
- [`docs/specs/core/originador-referral-program.spec.md`](docs/specs/core/originador-referral-program.spec.md) — `APPROVED` 2026-08-04; recompensa hibrida (bono fijo + % de `platformFeeCents`) gateada por `StripeConnectAccount`, multi-pais (Latinoamerica priorizada tras EE.UU.); Fase 3 bloqueada solo por el gate legal por pais (§12b), la dependencia F5 se retiro tras confirmar que reutiliza el mismo mecanismo de pago que ya usan los profesionales
- [`docs/architecture/ADR-025-mcp-external-tool-gateway.md`](docs/architecture/ADR-025-mcp-external-tool-gateway.md) — `ACCEPTED` el 2026-08-04, opción C: no construir ahora el cliente MCP externo. No es alcance activo. El consentimiento entrante (`apps/api/src/modules/mcp-consent`) es otro flujo y no publica rutas.

`APPROVED` autoriza el contrato, no implica código completo: ambas specs
siguen `code_status: IN_PROGRESS` (ver `IMPLEMENTATION_STATUS_MATRIX.md`).
Identidad universal: Fase 1-2 (`GET /v1/users/me/capabilities`, #539
`8e0ad1e3`) y el selector web (#568 `500bebc7`) son ancestros de `main`.
La UI sale solo si `SEMSE_IDENTITY_CAPABILITY_UI_ENABLED=true` o el tenant
está en `SEMSE_IDENTITY_CAPABILITY_UI_CANARY_TENANT_IDS`. Originador: #538
`6040d75e` y #569 `41eca604` (2026-08-26) son ancestros. El registro sale
solo si `SEMSE_ORIGINATOR_REGISTRATION_ENABLED=true` o el tenant está en
`SEMSE_ORIGINATOR_CANARY_TENANT_IDS`. El spec marca `activation_status:
CANARY` con evidencia del 2026-10-12; esa lectura no se repitió. La Fase 3
de recompensa real sigue sin iniciar (gate legal por país). El deploy de
estos SHA no se re-verificó el 2026-11-24.

Entregables:

- modelo de producto/UX para que un usuario tenga mas de una capacidad
  activa (cliente/profesional/originador) sin forzar un rol fijo por
  sesion — el schema de `Membership` ya lo permite, el gap es de producto;
- programa de recompensa para el rol "originador/facilitador", atado a
  hitos verificables (proyecto validado, primera propuesta, profesional
  contratado, primer milestone financiado, proyecto completado) — nunca a
  solo publicar;
- decision explicita, via ADR, sobre si/como reabrir orquestacion de
  herramientas externas (GitHub/Vercel/Railway/Docker) via MCP, dado que
  `SPEC-INT-001` ya se evaluo y se retiro (superseded por
  `packages/agents/src/developer-runtime.ts`).

Dependencias declaradas:

- **F2 (Tool Registry)** — cualquier tool externa que se apruebe se conecta
  al mismo mecanismo de policy/audit/approval, no a uno paralelo.
- **F7 (Prometeo Multimodal)** — sigue siendo el dueno de voz/vision
  nativas; F10 las consume, no las duplica.
- **Core/Identity (F0)** — el modelo multi-capacidad es un cambio
  fundacional de identidad/RBAC, no una feature de UI aislada.

Fuera de alcance por ADR-025 (`ACCEPTED`, 2026-08-04, opción C): no se
construye el cliente MCP externo. Ninguna tool externa entra al Tool
Registry por este tramo, y `prometeo-core.spec.md` mantiene su alcance
acotado a módulos internos. Reabrir eso exige otra decisión, no completar
un ADR que ya está cerrado.

Gate de salida: specs indexados (`pnpm spec:index`) y validados
(`pnpm spec:validate:strict`) — cumplido en el checkout del 2026-11-24
para el índice (219 specs, strict local 0/0). Las dos specs de este tramo
siguen `APPROVED` desde 2026-08-04 y `code_status: IN_PROGRESS`. ADR-025
ya está resuelto en la opción C. La fase 3 de pago real del originador
sigue sin iniciar.

## Reglas del programa

1. No big-bang rewrite ni rename masivo.
2. No introducir Temporal antes de demostrar que BullMQ no cubre el workflow.
3. No habilitar auto-merge ni mutaciones criticas autonomas.
4. Cada fase entrega un slice vertical verificable, no solo infraestructura.
5. Codigo, tests, merge y produccion se reportan por separado.
