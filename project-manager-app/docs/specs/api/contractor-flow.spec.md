---
id: "api.contractor-flow"
title: "Contractor Flow — organizaciones, cuadrillas, ofertas estructuradas y QA interno"
domain: "buildops"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-core"
risk: "high"
code_status: "NOT_STARTED"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - packages/schemas/src/index.ts
  - packages/db/prisma/schema.prisma
  - packages/auth/src/rbac.ts
  - apps/api/src/modules/contractor/contractor.controller.ts
  - apps/api/src/modules/contractor/contractor.service.ts
  - apps/api/src/modules/contractor/contractor-estimate.service.ts
related_tests: []
related_endpoints:
  - v1/contractor/leads
related_events: []
related_agents:
  - agt-001-verification-loop
last_verified: "2026-09-08"
---

# Spec: Contractor Flow — organizaciones, cuadrillas, ofertas estructuradas y QA interno

> Contrato ejecutable SDD 2.0. Código, CI, merge, deploy y activación se
> registran por separado; un deploy no demuestra activación ni verificación
> funcional.

## 1. Problema y resultado

**Para quién:** organizaciones contratistas (`ContractorOrgProfile`, una
extensión sobre `Org`, no un rol de usuario nuevo) que operan con cuadrilla
propia y necesitan ofertar, asignar trabajo y cobrar por hitos con control
de calidad — no el flujo de leads/CRM que ya existe.

**Problema:** `apps/api/src/modules/contractor/` hoy solo cubre dos cosas:
un CRM de leads (`ContractorLead` — pipeline `new → contacted →
estimate_sent → ...`) y un servicio de sugerencia de línea de estimado vía
IA (`contractor-estimate.service.ts`, que genera line items a partir de un
lead usando `AiModelGatewayService`). Ninguno de los dos modela una
organización contratista como entidad con identidad legal, licencias,
cuadrilla, ofertas estructuradas con desglose de línea y plan de hitos, ni
un flujo de ejecución con control de calidad interno antes de que el
cliente apruebe un hito. Verificado leyendo `contractor.controller.ts`,
`contractor.service.ts` y el modelo `ContractorLead` en
`packages/db/prisma/schema.prisma` — ninguno de los 11 modelos que este
spec introduce existe hoy, y no hay ningún spec de este dominio en
`docs/SPEC_INDEX.md` (solo existe `ui.mobile-admin-contractors`, que es la
pantalla móvil de solo-lectura sobre el CRM de leads, un dominio distinto).

**Origen de este trabajo:** el diseño y una primera implementación
completa (schema Zod, transiciones, controller, service, dos migraciones
SQL, una pantalla web y tests) ya existen — escritos por una sesión previa
de Claude Code que trabajaba 412 commits detrás de `origin/main` y nunca
llegó a commitear ni sincronizar. El diseño (organización como extensión
de `Org`, mapeo de ciclo de vida sobre el FSM de `Job` existente, gate de
QA interno antes de aprobación del cliente, `payout` como registro
contable sin splits automáticos) es sólido y se conserva aquí casi
íntegro. Lo que cambia es el estado de implementación: nada de esto existe
en ningún commit de `main`, y el schema de Prisma de `main` cambió miles
de líneas de forma independiente desde que esa sesión trabajó — el código
existente debe re-verificarse y las migraciones deben regenerarse contra
el schema actual, no reaplicarse tal cual (ver §7).

**Resultado esperado:** una organización contratista con
`trustStatus: verified` y credenciales vigentes puede ofertar
estructuradamente sobre un job, asignar cuadrilla, ejecutar hitos con
checklist y evidencia de campo, pasar un gate de QA interno antes de que
el cliente vea el hito como aprobable, emitir órdenes de cambio, y
registrar pagos a su cuadrilla como asiento contable (sin mover dinero
automáticamente).

## 2. Alcance

### Incluido

- `ContractorOrgProfile` + `ContractorCredential`: identidad legal
  (`legalName`, `ein`, `type`), `trustStatus`
  (`pending → documents_submitted → verified → suspended/expired`),
  licencias/seguros con vigencia y verificación explícita por Ops.
- `ContractorCrewMember`: cuadrilla referenciando profesionales existentes,
  con tarifa y rating internos (nunca visibles al cliente).
- `ContractorStructuredBid` + `ContractorBidLineItem` +
  `ContractorBidMilestonePlan`: oferta con desglose de línea
  (labor/materiales/equipo/permiso) cuyo total debe igualar la suma del
  plan de hitos (`contractorBidSchema`'s `.refine`, ver §3 guardas).
- `ContractorAssignment`: FSM de asignación de cuadrilla a un job
  (`proposed → accepted/declined/expired/cancelled`,
  `accepted → in_progress/cancelled`, `in_progress → completed/cancelled`).
- `ContractorMilestone` + `ContractorMilestoneEvidence`: FSM de hito
  (`pending → work_done → internal_qa_passed → client_approved → paid`,
  con `disputed` como rama desde `internal_qa_passed`/`client_approved`),
  gate de QA interno que exige checklist completo y al menos una evidencia
  de campo (foto/video/transcripción — un documento solo no basta) antes
  de permitir `internal_qa_passed`.
- Reporte de verificación de evidencia compatible con AGT-001
  (`blocked`/`needs_review`/`pass_ready`, con `confidence` y razones) para
  que el agente de verificación pueda recomendar sin decidir por el humano.
- `ContractorChangeOrder`: alcance/costo/plazo adicional con firma.
- `ContractorPayoutRecord`: registro contable de pago a cuadrilla,
  `method: external` únicamente en V1 (`platform_split` reservado, sin
  implementar).
- Mapeo del ciclo de vida contratista sobre el FSM canónico de `Job`
  (`contractorJobLifecycleMap`) — no se crea un segundo FSM de dominio
  paralelo al de `Job`, se proyecta sobre el existente.
- Permisos nuevos `contractors:read`/`contractors:write` en
  `packages/auth/src/rbac.ts` (no existen hoy, confirmado por grep).

### Fuera de alcance

- Sub-contratación de sub-contratistas — `allowSubcontracting` existe en
  el schema pero por defecto es `false` y esta fase no construye el flujo
  para activarlo.
- Splits automáticos de pago a cuadrilla vía la plataforma —
  `PayoutRecord.method: "platform_split"` es un valor reservado en el
  enum, sin servicio de pagos regulados detrás.
- Cualquier cambio al CRM de leads (`ContractorLead`) o al servicio de
  sugerencia de estimados (`contractor-estimate.service.ts`) — son
  dominios ya existentes y ortogonales; este spec los deja intactos.
- UI: este spec cubre el dominio API/datos. La pantalla web
  (`apps/web/app/(app)/worker/contractor/page.tsx`, 610 líneas ya
  escritas en el trabajo previo) se evalúa e implementa en un spec
  separado una vez que el contrato API esté aprobado y estable — no antes.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Admin de organización contratista | `contractors:write` | `tenantId` + `orgId` propio | Gestionar perfil, credenciales (subir, no verificar), cuadrilla, ofertas, hitos de su propia organización | Verificar su propio `trustStatus` o credenciales; ver ofertas/hitos de otra organización del mismo tenant |
| Miembro de cuadrilla | `contractors:read` (alcance acotado a sus propias asignaciones — a definir en plan técnico si requiere un permiso más granular) | Sus propias `ContractorAssignment` | Ver y responder a asignaciones propuestas | Editar la oferta, el perfil de organización o los hitos financieros |
| `OPS_ADMIN` | permisos `ops:*` ya existentes | Tenant-wide | Verificar `trustStatus` y credenciales, suspender una organización | — |
| Cliente (dueño del job) | permisos de proyecto/job ya existentes | Su propio job | Ver hitos en estado `client_approved`-elegible y aprobarlos | Ver ofertas de otras organizaciones compitiendo por el mismo job (si aplica marketplace), mutar checklist/evidencia |

- **Tenant boundary:** todo modelo nuevo lleva `tenantId` directo (no
  derivado solo de `orgId`), igual que el resto del schema — sin
  excepciones, confirmado en el diseño de la migración stasheada.
- **Ownership/resource policy:** un job referenciado por una oferta,
  asignación o hito debe pertenecer al tenant activo; lectura y mutación
  de hitos además requieren que la organización contratista activa sea la
  dueña del hito (`orgId` match), no solo el tenant.
- **Step-up o aprobación humana:** el gate de QA interno
  (`canPassContractorInternalQa`) es la aprobación humana explícita antes
  de exponer el hito como aprobable por el cliente — no hay paso
  automático de `work_done` a `internal_qa_passed`.
- **Datos `privacyCritical`:** identificadores de licencia/EIN
  (`ContractorCredential.identifier`, `ContractorOrgProfile.ein`) y
  documentos de evidencia (`ContractorMilestoneEvidence.url`, pueden
  incluir imágenes de la propiedad del cliente).
- **Requisitos de auditoría:** perfil, trust, cuadrilla, oferta,
  asignación, hito, evidencia, checklist y QA interno son todos
  auditables — ya declarado así en el diseño original, se mantiene.

## 4. Escenarios y criterios de aceptación

### P1 — Una organización sin credenciales vigentes no puede ofertar

```gherkin
DADO una ContractorOrgProfile con trustStatus "verified" pero una
  credencial ya expirada
CUANDO intenta crear una ContractorStructuredBid
ENTONCES la API rechaza la creación — canContractorBid exige
  trustStatus verified Y todas las credenciales verificadas y vigentes
```

### P2 — El total de la oferta debe cuadrar con el plan de hitos

```gherkin
DADO una oferta con line items que suman $5,000
CUANDO el plan de hitos adjunto suma un monto distinto
ENTONCES la validación del contrato (Zod refine) rechaza la oferta antes
  de tocar la base de datos
```

### P3 — Un hito no pasa QA interno sin checklist completo y evidencia de campo

```gherkin
DADO un hito "work_done" con un ítem de checklist requerido sin marcar
CUANDO se intenta la transición a "internal_qa_passed"
ENTONCES se rechaza y canPassContractorInternalQa reporta la razón exacta

DADO un hito con checklist completo pero solo evidencia tipo "document"
CUANDO se intenta la misma transición
ENTONCES se rechaza — se exige al menos una evidencia photo/video/
  field_transcription, un documento solo no es evidencia de campo
```

### P4 — El reporte de verificación es una recomendación, no una decisión

```gherkin
DADO un hito listo para QA (checklist completo + evidencia de campo)
CUANDO se solicita verifyContractorMilestoneEvidence
ENTONCES el reporte devuelve status "pass_ready" con confidence y razones,
  pero la transición de estado sigue exigiendo la acción explícita de un
  humano — el agente AGT-001 nunca aprueba un hito por sí mismo
```

Casos borde:

- [ ] Transición de asignación inválida (ej. `proposed → completed`
      directo) — `assertContractorTransition` lanza error explícito.
- [ ] Checklist/evidencia mutados después de `internal_qa_passed` — deben
      quedar bloqueados (ya declarado en el diseño original, verificar que
      el service lo aplique, no solo el schema).
- [ ] Un hito, oferta o asignación que referencia un job de otro tenant —
      rechazado por el boundary de tenant antes de cualquier lógica de
      negocio.

## 5. Contratos

### Fuente de verdad

`packages/schemas/src/contractor-flow.schema.ts` (ya escrito en el
trabajo previo, 373 líneas) — contratos Zod completos para
`ContractorOrg`, `ContractorCredential`, `CrewMember`,
`ContractorBid`/`ContractorBidLineItem`, `Assignment`,
`ContractorMilestone`/`ContractorEvidenceItem`,
`ContractorMilestoneEvidenceVerification`, `ContractorChangeOrder`,
`PayoutRecord`, las tablas de transición
(`contractorBidTransitions`, `assignmentTransitions`,
`contractorMilestoneTransitions`) y `contractorJobLifecycleMap`. Debe
re-exportarse desde `packages/schemas/src/index.ts` (confirmado: hoy no
lo hace, es un archivo nuevo sin integrar al barrel).

### API — nueva superficie bajo `v1/contractor`

```yaml
auth: required
permissions: ["contractors:read", "contractors:write"]
input_schema: contractor-flow.schema.ts (ver arriba)
output_schema: contractor-flow.schema.ts (ver arriba)
errors:
  400: oferta con line items != plan de hitos; transición inválida
  401: sin sesión
  403: rol sin contractors:read/write; organización no verificada intentando ofertar
  404: job/oferta/hito fuera del tenant u organización activos
  409: transición de estado en conflicto con el estado actual persistido
effects:
  audit_log: perfil, trust, credencial, cuadrilla, oferta, asignación, hito, evidencia, checklist, QA interno
  domain_event: a definir en plan técnico (no hay evento de dominio nuevo declarado en el diseño original — evaluar si amerita uno para integrarse con notifications/SSE)
  sse: no evaluado en el diseño original
  payment_governance: PayoutRecord es un registro contable, no un movimiento real de fondos — no toca EscrowService ni PaymentsService en V1
```

## 6. FSM, eventos y reconstrucción

- **Estado/FSM afectado:** tres FSM nuevos y acotados a este dominio —
  `contractorBidTransitions`, `assignmentTransitions`,
  `contractorMilestoneTransitions` — más un mapeo de solo-lectura
  (`contractorJobLifecycleMap`) sobre el FSM ya existente de `Job`. Este
  spec NO modifica el FSM de `Job` ni introduce un segundo lifecycle que
  compita con él.
- **Invariantes:** `docs/foundation/DOMAIN_INVARIANTS.md` — verificar en
  plan técnico que "un job pertenece a un tenant/org" siga siendo
  compatible con que una oferta/asignación/hito contratista referencie
  ese mismo job desde una organización contratista distinta a la del
  cliente.
- **Productor + outbox atómico / Consumidores + idempotencia:** no
  definidos en el diseño original — pendiente de decidir en plan técnico
  si una transición de hito (ej. `client_approved`) debe emitir un evento
  de dominio consumible por `NotificationsService` (el cliente hoy no se
  entera de nada de este flujo salvo que abra la pantalla).
- **Replay/rebuild, DLQ/compensación:** no aplica — no hay outbox/eventos
  definidos todavía en este dominio.

## 7. Datos y migración

- **Modelos Prisma:** 11 modelos nuevos —
  `ContractorOrgProfile`, `ContractorCredential`, `ContractorCrewMember`,
  `ContractorStructuredBid`, `ContractorBidLineItem`,
  `ContractorBidMilestonePlan`, `ContractorAssignment`,
  `ContractorMilestone`, `ContractorMilestoneEvidence`,
  `ContractorChangeOrder`, `ContractorPayoutRecord` — todos como
  extensión sobre `Org` (verificado: `model Org` en el `schema.prisma`
  actual de `main` no ha cambiado su forma base desde que este diseño se
  escribió — sigue siendo un tenant-scoped org con relaciones a
  `Job`/`Bid`/`Project`/etc., el supuesto de "migración idempotente sobre
  `Org`" del diseño original sigue siendo válido).
- **Migración:** las dos migraciones SQL ya escritas
  (`20260711000000_contractor_flow_v1`,
  `20260715000000_contractor_milestone_org_ownership`) **no se pueden
  reaplicar tal cual** — se generaron contra el schema de la rama vieja,
  y el `schema.prisma` de `main` cambió miles de líneas de forma
  independiente desde entonces (verificado: ~3452 líneas de diff propio
  de `main` sobre ese mismo archivo en el mismo período). El procedimiento
  correcto es: (1) agregar los 11 modelos al `schema.prisma` actual de
  `main`, (2) correr `pnpm --filter @semse/db prisma migrate dev --name
  contractor_flow_v1` para generar una migración nueva y consistente con
  el estado real de la base, (3) usar el SQL de las migraciones viejas
  únicamente como referencia de las columnas/índices ya diseñados, no
  como fuente para copiar-pegar.
- **Estrategia expand/contract:** pura expansión — 11 tablas nuevas, cero
  columnas nuevas en tablas existentes, cero backfill.
- **Compatibilidad hacia atrás:** total — nada existente cambia de forma.
- **Rollback de código:** revertir el PR; sin flag que apagar.
- **Rollback/forward-fix de datos:** `DROP TABLE` de las 11 tablas nuevas
  vía una migración de reversión si es necesario — no hay dato de
  producción todavía porque nada de esto se ha desplegado nunca.

## 8. Observabilidad, despliegue y activación

- **Métricas/SLO:** ninguna definida en el diseño original — evaluar en
  plan técnico si el gate de QA interno amerita una métrica de "tiempo
  hasta QA pass" dado que es un control de calidad, no solo un CRUD.
- **Feature flags:** ninguno definido — evaluar si esta superficie debe
  quedar detrás de un flag mientras se completa (dado el `risk: high` y
  que toca cuadrillas y pagos, aunque sea solo contable).
- **Plan de canary:** no definido — pendiente de plan técnico.
- **Evidencia de producción requerida:** un ciclo completo real (oferta →
  asignación → hito → QA interno → aprobación de cliente → payout
  registrado) con una organización contratista real de staging antes de
  `VERIFIED`.
- **Owner operativo:** `semse-core`.

## 9. Tests requeridos

- [ ] `contractor-flow-schema.test.ts` — ya escrito en el trabajo previo
      (212 líneas): validación de contratos, guardas de transición,
      gate de QA interno, reporte de verificación de evidencia. Debe
      re-ejecutarse y confirmarse verde contra el archivo de schema una
      vez integrado a `packages/schemas/src/index.ts`.
- [ ] `contractor.service.test.ts` / `contractor.controller.test.ts` —
      existe una versión previa del controller test; debe re-escribirse
      contra el service/controller reales una vez porteados a `main`,
      no asumirse compatible sin correrlo.
- [ ] Tests de boundary: job de otro tenant, organización no verificada
      ofertando, hito mutado post-QA.
- [ ] `pnpm --filter @semse/api test:unit` verde.
- [ ] `pnpm typecheck` limpio.

## 10. Mapa de implementación

### API (`apps/api`, `packages/db`, `packages/schemas`, `packages/auth`)

- `packages/schemas/src/contractor-flow.schema.ts` — integrar al barrel
  (`index.ts`).
- `packages/db/prisma/schema.prisma` — agregar los 11 modelos; generar
  migración nueva (no reaplicar las SQL viejas, ver §7).
- `apps/api/src/modules/contractor/contractor.service.ts` — portar la
  lógica de negocio del diseño previo (813 líneas de diff sobre el
  service actual), re-verificando contra el `contractor.service.ts` real
  de `main` línea por línea, no reemplazando el archivo completo (main
  ya tiene lógica de leads/estimado que debe preservarse intacta).
- `apps/api/src/modules/contractor/contractor.controller.ts` — agregar
  las rutas nuevas (`org/profile`, `credentials`, `crew`, `bids`,
  `assignments`, `milestones`, `change-orders`, `payouts`) sin tocar las
  rutas de `leads` existentes.
- `packages/auth/src/rbac.ts` — agregar `contractors:read`/
  `contractors:write` a los roles que correspondan (a decidir en plan
  técnico: probablemente `PRO` y un nuevo scope de admin de organización
  contratista, no `CLIENT`).

### Fuera de este mapa (specs separados)

- UI web (`apps/web/app/(app)/worker/contractor/page.tsx`).
- Cualquier evento de dominio/SSE para notificar al cliente.

## 11. Investigación externa

No aplica — dominio 100% interno, sin integración de terceros nueva.

## 12. Gates de cierre

- [ ] Spec enlazado por `pnpm spec:index`
- [ ] Spec, plan, tasks y checklist coherentes
- [ ] Tests derivados del spec y verdes
- [ ] `pnpm spec:validate:strict` verde
- [ ] CI `PASS`
- [ ] PR fusionado y SHA registrado
- [ ] Deployment terminal `DEPLOYED`
- [ ] Activación/canary verificada con un ciclo real completo
- [ ] `production_evidence` y `last_verified` actualizados
- [ ] Sólo entonces `status: VERIFIED`

## Nota de alcance para la sesión coordinadora

Este spec cubre el V1 completo tal como lo definió el diseño original
(perfil+credenciales, cuadrilla, ofertas estructuradas, asignaciones,
hitos+QA+evidencia, órdenes de cambio, payouts) en un solo documento,
seguido fielmente. Es grande: 11 modelos nuevos, ~813 líneas de service,
~215 líneas de controller nuevas, más UI separada. **Recomiendo evaluar
partirlo en 2 PRs/specs de implementación** (no de diseño — el diseño es
uno solo y no debería fragmentarse) antes de escribir plan.md/tasks.md:

1. Identidad y oferta: `ContractorOrgProfile` + `ContractorCredential` +
   `ContractorCrewMember` + `ContractorStructuredBid` (+ line items y
   plan de hitos) + permisos nuevos. Es la base sin la cual nada más
   tiene sentido, y es probable por sí sola.
2. Ejecución y cierre: `ContractorAssignment` + `ContractorMilestone` (+
   evidencia y gate de QA) + `ContractorChangeOrder` +
   `ContractorPayoutRecord`. Depende del primero.

Esta nota es una recomendación, no una decisión — la sesión coordinadora
decide si spliteamos antes de aprobar.
