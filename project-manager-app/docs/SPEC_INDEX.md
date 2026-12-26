# SPEC_INDEX — SEMSEproject

**Actualización:** generada con `pnpm spec:index`
**Gobierno:** `docs/SDD_GOVERNANCE.md`
**Plantilla:** `.specify/templates/overrides/semse-spec.md`

> Si una capacidad no tiene spec indexado y `APPROVED`, no se implementa.
> `IMPLEMENTED` no equivale a fusionado/desplegado/activo. Para specs SDD 2.0
> esas etapas aparecen en columnas independientes.

## Fuentes arquitectónicas

1. [`architecture/CURRENT_ARCHITECTURE.md`](architecture/CURRENT_ARCHITECTURE.md)
2. [`SEMSE_CONTEXT.md`](SEMSE_CONTEXT.md)
3. [`architecture/IMPLEMENTATION_STATUS_MATRIX.md`](architecture/IMPLEMENTATION_STATUS_MATRIX.md)
4. [`SOURCE_OF_TRUTH.md`](SOURCE_OF_TRUTH.md)
5. [`../ROADMAP.md`](../ROADMAP.md)

## Corte 2026-11-25

`main` y el SHA de producción son `f863b00b549969039bffb38640fcf514e0fdd0d9`.
#1168, #1172, #1185, #1186 y #1187 están mergeados y desplegados. F1, F2 y F4
están completos en código y no están verificados como fase en producción
(`docs/reportes/2026-11-24_f1-f2-f4-closure-verification.md`). Proyecto
Railway `SEMSEproject`; servicios `semse-API`, `semse-web`, `semse-worker`,
`semse-vision`.

La matriz generada sale del frontmatter de cada spec (`pnpm spec:index`).
Las columnas Deploy y Activation de cada fila siguen siendo esa metadata:
no se reescribieron contra el SHA `f863b00b`.

No se re-auditó fila por fila. Estas sí se contrastaron con git y con el
código:

- `ui.mobile-product-consolidation`: `merge_status` pasa a `MERGED` porque
  #598 (`a42600ec`) es ancestro de `main`. `code_status` sigue `IN_PROGRESS`:
  los gates de dispositivo y tienda no se re-ejecutaron. `deploy_status`
  sigue `NOT_DEPLOYED` porque no se confirmó un release, no porque la app
  falte en el monorepo.
- `operations.mission-control-2`: ya estaba `MERGED`. El código se enciende
  con `SEMSE_MISSION_CONTROL_V2_ENABLED=true` o la lista canario. `INACTIVE`
  coincide con el default del código cuando la variable no está. La evidencia
  de canary del 2026-10-11 dentro del spec no se releyó.
- `core.universal-identity-multi-role`: #539 y #568 son ancestros. El
  `verification_scope` que decía “fase 3 sin mergear” estaba vencido. El
  selector web sigue detrás de `SEMSE_IDENTITY_CAPABILITY_UI_ENABLED` o su
  lista canario. `DEPLOYED` en la fila es evidencia vieja del spec, no
  re-verificada desde 2026-08-13.
- `core.originador-referral-program`: #569 (`41eca604`) está en `main`. La
  columna `CANARY` es la evidencia del spec del 2026-10-12, no re-verificada.
  En código el registro exige `SEMSE_ORIGINATOR_REGISTRATION_ENABLED=true` o
  `SEMSE_ORIGINATOR_CANARY_TENANT_IDS`.
- `core.geofence-policy`, `core.crews-worksites` y
  `core.worksite-location-binding` siguen `UNMERGED` / `IN_PROGRESS` en el
  frontmatter. El código de OPEN-18 sí está en `f863b00b` (#1168 servidor,
  #1172 web y móvil) y desplegado. El flag de geocerca sigue apagado si la
  variable no es `true`. `SEMSE_WORKSITE_BINDING_ENABLED` es otro interruptor
  del vínculo de obra.

El inventario de “mergeado y no encendido” sigue en el PR abierto
[#1142](https://github.com/Semse-projet/project-manager-app/pull/1142). No
está en `main`. Sus lecturas de Railway no se re-verificaron desde
2026-11-12.

## Estados

| Estado | Uso |
|---|---|
| `DRAFT` | Requisitos incompletos; no implementar |
| `REVIEW` | En revisión/clarificación; no implementar |
| `APPROVED` | Contrato autorizado |
| `IMPLEMENTED` | Código y tests completos; entrega aún puede estar pendiente |
| `VERIFIED` | CI, merge, deploy y activación verificados |
| `DEPRECATED` | Sólo referencia histórica |

Las filas `legacy` en delivery metadata corresponden a specs SDD 1.x. Se
migran a SDD 2.0 cuando se modifican sustancialmente; no se inventa evidencia
retroactiva.

<!-- SPEC_INDEX:START -->
## Matriz SDD Generada

> Bloque generado por `pnpm spec:index`. Editar metadata en cada spec, no esta tabla.

| Spec ID | Domain | Spec | Code | CI | Merge | Deploy | Activation | Risk | Tests | Last Verified |
|---|---|---|---|---|---|---|---|---|---|---|
| [semse-agent-architecture](specs/agents/SEMSE_AGENT_ARCHITECTURE.spec.md) | agents | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [semse-forge-agent-harness](specs/agents/SEMSE_FORGE_AGENT_HARNESS.spec.md) | agents | APPROVED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-17 |
| [agents.agent-queue-retry-idempotency](specs/agents/agent-queue-retry-idempotency.spec.md) | agents | APPROVED | COMPLETE | PASS | MERGED | DEPLOYED | INACTIVE | medium | yes | 2026-10-12 |
| [agents.agent-skills-aaa-expansion](specs/agents/agent-skills-aaa-expansion.spec.md) | agents | APPROVED | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | no | 2026-09-08 |
| [agents.agent-skills-aaa](specs/agents/agent-skills-aaa.spec.md) | agents | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-10-27 |
| [agents.browser-agent-runtime-guard](specs/agents/browser-agent-runtime-guard.spec.md) | agents | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | no | 2026-10-12 |
| [agt-002-prometeo-core](specs/agents/prometeo-core.spec.md) | agents | IMPLEMENTED | COMPLETE | NOT_RUN | MERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-08-17 |
| [agt-001-verification-loop](specs/agents/verification-loop.spec.md) | agents | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-07-04 |
| [agro.audio-ssrf-containment](specs/agro/agro-audio-ssrf-containment.spec.md) | agro | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | no | 2026-10-13 |
| [agro.audio-ssrf-p0](specs/agro/agro-audio-ssrf-p0.spec.md) | agro | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-10-14 |
| [agro.domain-events](specs/agro/agro-domain-events.spec.md) | agro | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-09-26 |
| [agro.evidence-upload](specs/agro/agro-evidence-upload.spec.md) | agro | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-09-25 |
| [agro.incident-ops](specs/agro/agro-incident-ops.spec.md) | agro | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-25 |
| [agro.mobile-report](specs/agro/agro-mobile-report.spec.md) | agro | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-09-27 |
| [agro.prometeo-intake](specs/agro/agro-prometeo-intake.spec.md) | agro | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-26 |
| [agro.task-jobtask-convergence](specs/agro/agro-task-jobtask-convergence.spec.md) | agro | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-25 |
| [agro.workforce-taxonomy](specs/agro/agro-workforce.spec.md) | agro | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-25 |
| [api-agents-runtime](specs/api/agents.spec.md) | agents | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-23 |
| [api.auth-account-session-remediation](specs/api/auth-account-session-remediation.spec.md) | auth | VERIFIED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-23 |
| [api-bff-auth-boundary](specs/api/bff-auth-boundary.spec.md) | auth | VERIFIED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-25 |
| [api-buildops](specs/api/buildops.spec.md) | buildops | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-08-13 |
| [api-change-orders](specs/api/change-orders.spec.md) | change-orders | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-09-19 |
| [api-communications](specs/api/communications.spec.md) | communications | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-07 |
| [api-consciousness-observer](specs/api/consciousness.spec.md) | ops | VERIFIED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-06-09 |
| [api.contractor-flow](specs/api/contractor-flow.spec.md) | buildops | APPROVED | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | 2026-09-08 |
| [api-contract-lifecycle](specs/api/contracts.spec.md) | contracts | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [api-cost-engine](specs/api/cost-engine.spec.md) | pricing | DRAFT | NOT_STARTED | NOT_RUN | MERGED | NOT_DEPLOYED | INACTIVE | high | yes | NOT_VERIFIED |
| [api-dispute-lifecycle](specs/api/disputes.spec.md) | disputes | VERIFIED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-23 |
| [api-evidence-upload-review](specs/api/evidence.spec.md) | evidence | VERIFIED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-25 |
| [api-field-ops](specs/api/field-ops.spec.md) | field-ops | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-25 |
| [api.governance-tenant-boundary](specs/api/governance-tenant-boundary.spec.md) | governance | VERIFIED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-25 |
| [api-smart-intake](specs/api/intake.spec.md) | smart-intake | VERIFIED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-06-09 |
| [api-job-lifecycle-bids](specs/api/jobs.spec.md) | jobs | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-23 |
| [api-matching](specs/api/matching.spec.md) | matching | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-07 |
| [api-milestone-lifecycle](specs/api/milestones.spec.md) | milestones | VERIFIED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-17 |
| [api-payments-escrow](specs/api/payments.spec.md) | payments | VERIFIED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-25 |
| [api.payout-method-tokenization](specs/api/payout-method-tokenization.spec.md) | payments | REVIEW | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-10-04 |
| [api-prometeo-copilot](specs/api/prometeo-copilot.spec.md) | prometeo | REVIEW | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-07-18 |
| [api-prometeo-orchestrator](specs/api/prometeo-orchestrator.spec.md) | prometeo | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-07-18 |
| [api-prometeo-rag-trade-knowledge](specs/api/prometeo.spec.md) | prometeo | REVIEW | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-07-12 |
| [api.rbac-explicit-boundary](specs/api/rbac-explicit-boundary.spec.md) | core | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-12 |
| [api.readiness](specs/api/readiness.spec.md) | platform | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-12 |
| [api-reservations](specs/api/reservations.spec.md) | reservations | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-23 |
| [api-sense-workspace](specs/api/sense-workspace.spec.md) | workspace | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | low | yes | 2026-07-18 |
| [auth.session-revocation-architecture](specs/api/session-revocation-architecture.spec.md) | auth | REVIEW | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-23 |
| [api-smart-intake-demolition](specs/api/smart-intake-demolition.spec.md) | smart-intake | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | NOT_VERIFIED |
| [api-smart-intake-fencing-decks](specs/api/smart-intake-fencing-decks.spec.md) | smart-intake | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | NOT_VERIFIED |
| [api-smart-intake-handyman](specs/api/smart-intake-handyman.spec.md) | smart-intake | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | NOT_VERIFIED |
| [api-smart-intake-masonry-concrete](specs/api/smart-intake-masonry-concrete.spec.md) | smart-intake | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | NOT_VERIFIED |
| [api-smart-intake-moving](specs/api/smart-intake-moving.spec.md) | smart-intake | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | NOT_VERIFIED |
| [api-smart-intake-pressure-washing](specs/api/smart-intake-pressure-washing.spec.md) | smart-intake | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | NOT_VERIFIED |
| [api.travel-assignments-settlement](specs/api/travel.spec.md) | travel | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-25 |
| [api.vision-service-security](specs/api/vision-service-security.spec.md) | evidence | VERIFIED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-23 |
| [api.worker-verification-remediation](specs/api/worker-verification-remediation.spec.md) | trust | REVIEW | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-10-04 |
| [aut-001-permanent-loops](specs/autonomy/permanent-loops.spec.md) | autonomy | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-07-04 |
| [communications.rename-fase2](specs/communications/communications-rename-fase2.spec.md) | communications | APPROVED | legacy | legacy | legacy | legacy | legacy | medium | no | 2026-07-19 |
| [core.account-center](specs/core/account-center.spec.md) | core | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-25 |
| [core.business-access-foundation](specs/core/business-access-foundation.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-10-12 |
| [core.business-offers](specs/core/business-offers.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-10-20 |
| [core.communications-canonical-model](specs/core/communications-canonical-model.spec.md) | core | APPROVED | legacy | legacy | legacy | legacy | legacy | medium | no | 2026-07-19 |
| [core.crew-supervisor-delegations](specs/core/crew-supervisor-delegations.spec.md) | core | APPROVED | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | 2026-11-27 |
| [core.crews-worksites](specs/core/crews-worksites.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-11-22 |
| [core.daily-reports-export](specs/core/daily-reports-export.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-12-11 |
| [core.daily-reports](specs/core/daily-reports.spec.md) | core | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-12-11 |
| [core.geofence-policy](specs/core/geofence-policy.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-11-12 |
| [core.header-identity-fail-closed](specs/core/header-identity-fail-closed.spec.md) | core | VERIFIED | COMPLETE | PASS | MERGED | DEPLOYED | ACTIVE | high | yes | 2026-11-08 |
| [core.identity-attestation](specs/core/identity-attestation.spec.md) | core | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-08-29 |
| [core.knowledge-contributor-asr-openai-whisper](specs/core/knowledge-contributor-asr-openai-whisper.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-09-24 |
| [core.knowledge-contributor-curated-library](specs/core/knowledge-contributor-curated-library.spec.md) | core | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | no | 2026-10-18 |
| [core.knowledge-contributor-demo-mission-guards](specs/core/knowledge-contributor-demo-mission-guards.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-09-24 |
| [core.knowledge-contributor-evidence-promotion](specs/core/knowledge-contributor-evidence-promotion.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-18 |
| [core.knowledge-contributor-human-review-workspace](specs/core/knowledge-contributor-human-review-workspace.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-09-18 |
| [core.knowledge-contributor-observation-synthesis](specs/core/knowledge-contributor-observation-synthesis.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-09-24 |
| [core.knowledge-contributor-rag-ingestion](specs/core/knowledge-contributor-rag-ingestion.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-19 |
| [core.knowledge-contributor-registry](specs/core/knowledge-contributor-registry.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-09-18 |
| [core.knowledge-contributor-reward-hardening](specs/core/knowledge-contributor-reward-hardening.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-09-19 |
| [core.knowledge-contributor-transcript-observation](specs/core/knowledge-contributor-transcript-observation.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-17 |
| [core.labor-policy](specs/core/labor-policy.spec.md) | core | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-10-18 |
| [core.org-audit-export](specs/core/org-audit-export.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-12-11 |
| [core.org-invitations-roles](specs/core/org-invitations-roles.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-12-11 |
| [core.org-invitations](specs/core/org-invitations.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-10-20 |
| [core.org-membership-status](specs/core/org-membership-status.spec.md) | core | DRAFT | COMPLETE | PASS | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-18 |
| [core.originador-referral-program](specs/core/originador-referral-program.spec.md) | core | APPROVED | IN_PROGRESS | PASS | MERGED | DEPLOYED | CANARY | critical | yes | 2026-10-12 |
| [core.preferred-organization-context](specs/core/preferred-organization-context.spec.md) | core | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | no | 2026-09-18 |
| [core.prometeo-business-os](specs/core/prometeo-business-os.spec.md) | core | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-10-18 |
| [core.skills](specs/core/skills.spec.md) | core | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-10-18 |
| [core.task-allocations](specs/core/task-allocations.spec.md) | core | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-11-21 |
| [core.universal-identity-multi-role](specs/core/universal-identity-multi-role.spec.md) | core | APPROVED | IN_PROGRESS | PASS | MERGED | DEPLOYED | INACTIVE | high | yes | 2026-08-13 |
| [core.worksite-location-binding](specs/core/worksite-location-binding.spec.md) | core | APPROVED | IN_PROGRESS | PASS | MERGED | DEPLOYED | INACTIVE | critical | yes | 2026-11-27 |
| [semse-creator-platform](specs/creator/SEMSE_CREATOR_PLATFORM.spec.md) | creator | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-17 |
| [evidence.canonical-fase1](specs/evidence/evidence-canonical-fase1.spec.md) | evidence | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-19 |
| [evidence.field-memory-capture-session](specs/evidence/field-memory-capture-session.spec.md) | evidence | APPROVED | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-10-11 |
| [semse-forge-deployment-provider](specs/forge/SEMSE_FORGE_DEPLOYMENT_PROVIDER.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-07-17 |
| [semse-forge-observation-provider](specs/forge/SEMSE_FORGE_OBSERVATION_PROVIDER.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-17 |
| [semse-forge-patch-planner](specs/forge/SEMSE_FORGE_PATCH_PLANNER.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-17 |
| [semse-forge-patch-writer](specs/forge/SEMSE_FORGE_PATCH_WRITER.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-17 |
| [semse-forge-pr-package-provider](specs/forge/SEMSE_FORGE_PR_PACKAGE_PROVIDER.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-07-18 |
| [semse-forge-rollback-provider](specs/forge/SEMSE_FORGE_ROLLBACK_PROVIDER.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-17 |
| [semse-forge-runtime-integration](specs/forge/SEMSE_FORGE_RUNTIME_INTEGRATION.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-17 |
| [semse-forge-sandbox-provider](specs/forge/SEMSE_FORGE_SANDBOX_PROVIDER.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-17 |
| [semse-forge-sdd](specs/forge/SEMSE_FORGE_SDD.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-17 |
| [semse-forge-security-review-provider](specs/forge/SEMSE_FORGE_SECURITY_REVIEW_PROVIDER.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-17 |
| [semse-forge-tool-adapter](specs/forge/SEMSE_FORGE_TOOL_ADAPTER.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-17 |
| [semse-forge-verification-provider](specs/forge/SEMSE_FORGE_VERIFICATION_PROVIDER.spec.md) | forge | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-18 |
| [fsm-agent-run-lifecycle](specs/fsm/agent-run-lifecycle.spec.md) | agents | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-23 |
| [fsm-buildops-plan-lifecycle](specs/fsm/buildops-lifecycle.spec.md) | buildops | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [fsm-escrow-lifecycle](specs/fsm/escrow-lifecycle.spec.md) | payments | VERIFIED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-06-09 |
| [forge-run-lifecycle](specs/fsm/forge-run-lifecycle.spec.md) | fsm | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-17 |
| [fsm-job-lifecycle](specs/fsm/job-lifecycle.spec.md) | jobs | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-17 |
| [fsm-milestone-lifecycle](specs/fsm/milestone-lifecycle.spec.md) | milestones | VERIFIED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-17 |
| [fsm-reservation-lifecycle](specs/fsm/reservation-lifecycle.spec.md) | reservations | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-23 |
| [governance.audit-remediation-program](specs/governance/audit-remediation-program.spec.md) | governance | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-10-04 |
| [integrations.voicestudio-voice-gateway](specs/integrations/voicestudio-voice-gateway.spec.md) | integrations | APPROVED | IN_PROGRESS | PASS | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-11-07 |
| [knowledge.agent-memory-governance](specs/knowledge/agent-memory-governance.spec.md) | knowledge | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-26 |
| [labor.free-project-archive-restore](specs/labor/free-project-archive-restore.spec.md) | labor | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | NOT_VERIFIED |
| [labor.free-project-mutation-guard](specs/labor/free-project-mutation-guard.spec.md) | labor | IMPLEMENTED | COMPLETE | PASS | MERGED | DEPLOYED | ACTIVE | high | yes | 2026-10-15 |
| [labor.engine-remediation](specs/labor/labor-engine-remediation.spec.md) | labor | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-25 |
| [labor.owner-email-confirmation](specs/labor/owner-email-confirmation.spec.md) | labor | APPROVED | IN_PROGRESS | PASS | MERGED | DEPLOYED | INACTIVE | critical | yes | 2026-12-11 |
| [labor.personal-continuity](specs/labor/personal-continuity.spec.md) | labor | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | no | 2026-10-24 |
| [labor.personal-record-export](specs/labor/personal-record-export.spec.md) | labor | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | no | 2026-10-24 |
| [labor.time-tracking-consolidation](specs/labor/time-tracking-consolidation.spec.md) | labor | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-19 |
| [labor.weekly-reconciliation](specs/labor/weekly-reconciliation.spec.md) | labor | APPROVED | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | no | 2026-11-30 |
| [labor.worker-independence-growth-program](specs/labor/worker-independence-growth-program.spec.md) | labor | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | no | 2026-10-24 |
| [operations.jobs-bids-event-projection](specs/operations/jobs-bids-event-projection.spec.md) | operations | IMPLEMENTED | COMPLETE | PASS | MERGED | DEPLOYED | CANARY | high | yes | 2026-08-26 |
| [operations.mission-control-2](specs/operations/mission-control-2.spec.md) | operations | IMPLEMENTED | COMPLETE | PASS | MERGED | DEPLOYED | INACTIVE | critical | yes | 2026-08-12 |
| [operations.project-lifecycle-projection](specs/operations/project-lifecycle-projection.spec.md) | operations | VERIFIED | COMPLETE | PASS | MERGED | DEPLOYED | CANARY | critical | yes | 2026-07-31 |
| [operations.weather-provider-chain](specs/operations/weather-provider-chain.spec.md) | operations | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-02 |
| [payments.escrow-release-command](specs/payments/escrow-release-command.spec.md) | payments | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-10-12 |
| [payments.shared-economic-ledger](specs/payments/shared-economic-ledger.spec.md) | payments | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | no | 2026-10-10 |
| [platform.access-deny-audit](specs/platform/access-deny-audit.spec.md) | platform | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-12-11 |
| [platform.admin-integration-trust-status](specs/platform/admin-integration-trust-status.spec.md) | platform | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-09-25 |
| [platform.canonical-state-registry](specs/platform/canonical-state-registry.spec.md) | platform | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-08-28 |
| [platform.event-backbone-f1](specs/platform/event-backbone.spec.md) | platform | APPROVED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-07-12 |
| [platform.finance-resource-scope](specs/platform/finance-resource-scope.spec.md) | platform | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-10-05 |
| [platform.library-hub-override-compatibility](specs/platform/library-hub-override-compatibility.spec.md) | platform | REVIEW | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | NOT_VERIFIED |
| [platform.pilot-fieldops-smoke](specs/platform/pilot-fieldops-smoke.spec.md) | platform | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | 2026-12-06 |
| [platform.product-intelligence](specs/platform/product-intelligence.spec.md) | platform | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-08-27 |
| [platform.production-convergence-f3-f9](specs/platform/production-convergence-program.spec.md) | platform | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-07-31 |
| [platform.release-provenance](specs/platform/release-provenance.spec.md) | platform | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-11-27 |
| [platform.resource-scope](specs/platform/resource-scope.spec.md) | platform | APPROVED | IN_PROGRESS | PASS | MERGED | DEPLOYED | INACTIVE | high | yes | 2026-10-05 |
| [platform.semse-library-hub-f1-inventory](specs/platform/semse-library-hub-f1-inventory.spec.md) | platform | APPROVED | COMPLETE | PASS | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-10-26 |
| [platform.semse-library-hub](specs/platform/semse-library-hub.spec.md) | platform | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | NOT_VERIFIED |
| [platform.semse-mcp-delegated-consent](specs/platform/semse-mcp-delegated-consent.spec.md) | platform | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | NOT_VERIFIED |
| [platform.semse-mcp-project-read](specs/platform/semse-mcp-project-read.spec.md) | platform | REVIEW | NOT_STARTED | NOT_RUN | MERGED | NOT_DEPLOYED | INACTIVE | critical | no | NOT_VERIFIED |
| [platform.semse-prometeo-interoperability](specs/platform/semse-prometeo-interoperability.spec.md) | platform | REVIEW | NOT_STARTED | NOT_RUN | MERGED | NOT_DEPLOYED | INACTIVE | critical | no | NOT_VERIFIED |
| [platform.signed-file-access](specs/platform/signed-file-access.spec.md) | platform | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-09-30 |
| [platform.tenant-capability-policy](specs/platform/tenant-capability-policy.spec.md) | platform | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-12-11 |
| [platform.universal-connector-trust](specs/platform/universal-connector-trust.spec.md) | platform | APPROVED | IN_PROGRESS | FAIL | MERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-10-06 |
| [prometeo.agent-decision-retrieval](specs/prometeo/agent-decision-retrieval.spec.md) | prometeo | REVIEW | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | no | 2026-08-17 |
| [prometeo.ai-pricing-catalog](specs/prometeo/ai-pricing-catalog.spec.md) | prometeo | APPROVED | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-10-01 |
| [prometeo.cache-control](specs/prometeo/cache-control.spec.md) | prometeo | REVIEW | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | no | 2026-08-17 |
| [prometeo.capability-manifest](specs/prometeo/capability-manifest.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [prometeo.chat-actions](specs/prometeo/chat-actions.spec.md) | prometeo | APPROVED | IN_PROGRESS | PASS | MERGED | DEPLOYED | INACTIVE | high | no | 2026-10-07 |
| [prometeo.chat-evidence](specs/prometeo/chat-evidence.spec.md) | prometeo | APPROVED | IN_PROGRESS | PASS | MERGED | DEPLOYED | ACTIVE | high | yes | 2026-10-10 |
| [prometeo.conversation-history](specs/prometeo/conversation-history.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-21 |
| [prometeo.conversation-intelligence](specs/prometeo/conversation-intelligence-foundation.spec.md) | prometeo | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-10-06 |
| [prometeo.decision-ledger](specs/prometeo/decision-ledger.spec.md) | prometeo | REVIEW | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | 2026-11-06 |
| [prometeo.document-sharing-grants](specs/prometeo/document-sharing-grants.spec.md) | prometeo | REVIEW | COMPLETE | PASS | MERGED | DEPLOYED | INACTIVE | critical | yes | 2026-11-01 |
| [prometeo.follow-up-suggestions](specs/prometeo/follow-up-suggestions.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-21 |
| [prometeo.grounding-marks](specs/prometeo/grounding-marks.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [prometeo.inline-actions](specs/prometeo/inline-actions.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-12-11 |
| [prometeo.jev-decision-layer](specs/prometeo/jev-decision-layer.spec.md) | prometeo | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-24 |
| [prometeo.jev-human-review-queue](specs/prometeo/jev-human-review-queue.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-26 |
| [prometeo.live-sessions](specs/prometeo/live-sessions.spec.md) | prometeo | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | 2026-09-07 |
| [prometeo.mobile-document-attach](specs/prometeo/mobile-document-attach.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-21 |
| [prometeo.model-gateway-unification](specs/prometeo/model-gateway-unification.spec.md) | prometeo | REVIEW | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | 2026-08-27 |
| [prometeo.omniverse-adapter](specs/prometeo/omniverse-adapter.spec.md) | prometeo | REVIEW | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | 2026-11-06 |
| [prometeo.operational-intelligence-program](specs/prometeo/operational-intelligence-program.spec.md) | prometeo | REVIEW | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | 2026-10-25 |
| [prometeo.pdf-export](specs/prometeo/pdf-export.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [prometeo.portfolio-summary](specs/prometeo/portfolio-summary.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [prometeo.preference-commands](specs/prometeo/preference-commands.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [prometeo.proactive-alerts](specs/prometeo/proactive-alerts.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [prometeo.proactive-suggestions](specs/prometeo/proactive-suggestions.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [prometeo.project-management-assistant](specs/prometeo/project-management-assistant.spec.md) | prometeo | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-11 |
| [prometeo.project-picker](specs/prometeo/project-picker.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [prometeo.reply-continuation](specs/prometeo/reply-continuation.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [prometeo.reply-feedback](specs/prometeo/reply-feedback.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-11 |
| [prometeo.responsive-replies](specs/prometeo/responsive-replies.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [prometeo.session-recap](specs/prometeo/session-recap.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [prometeo.stop-edit-regenerate](specs/prometeo/stop-edit-regenerate.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-21 |
| [prometeo.technical-drawing-reading](specs/prometeo/technical-drawing-reading.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-12 |
| [prometeo.tool-call-audit-lineage](specs/prometeo/tool-call-audit-lineage.spec.md) | prometeo | APPROVED | IN_PROGRESS | NOT_RUN | MERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-10-25 |
| [prometeo.tool-registry-governance-f2](specs/prometeo/tool-registry-governance.spec.md) | prometeo | APPROVED | legacy | legacy | legacy | legacy | legacy | critical | no | 2026-07-20 |
| [prometeo.tool-result-multimodal](specs/prometeo/tool-result-multimodal.spec.md) | prometeo | IMPLEMENTED | COMPLETE | PASS | MERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-08-27 |
| [prometeo.unified-graph-contract](specs/prometeo/unified-graph-contract.spec.md) | prometeo | REVIEW | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | 2026-11-06 |
| [prometeo.unified-query-lineage](specs/prometeo/unified-query-lineage.spec.md) | prometeo | REVIEW | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | 2026-11-06 |
| [prometeo.user-memory](specs/prometeo/user-memory.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-11 |
| [prometeo.voice-dictation](specs/prometeo/voice-dictation.spec.md) | prometeo | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-11 |
| [satellites.sdd-harness](specs/satellites/SAT-000-sdd-harness.spec.md) | agents | APPROVED | legacy | legacy | legacy | legacy | legacy | high | no | 2026-07-12 |
| [satellites.semse-sdk](specs/satellites/SAT-001-semse-sdk.spec.md) | api | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-08-27 |
| [satellites.alexa-voice](specs/satellites/SAT-002-alexa-voice-channel.spec.md) | communications | APPROVED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-07-07 |
| [satellites.mobile-app](specs/satellites/SAT-003-mobile-app-client.spec.md) | ui | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-07 |
| [satellites.graphify-knowledge](specs/satellites/SAT-004-graphify-knowledge.spec.md) | rag | APPROVED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-07-07 |
| [satellites.storage-driver](specs/satellites/SAT-005-storage-driver.spec.md) | evidence | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-08-17 |
| [satellites.protools-embed](specs/satellites/SAT-006-protools-embed.spec.md) | tools | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | no | 2026-08-17 |
| [satellites.outbound-webhooks](specs/satellites/SAT-007-outbound-webhooks.spec.md) | api | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-08-27 |
| [satellites.observer-nodes](specs/satellites/SAT-008-observer-satellite-nodes.spec.md) | ops | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | no | 2026-08-17 |
| [tasks.task-unification-fase1](specs/tasks/task-unification-fase1.spec.md) | tasks | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-07-19 |
| [m1-1-material-pricing](specs/tools/fase-1/m1.1-material-pricing.spec.md) | tools | VERIFIED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-06-09 |
| [m1-2-regional-costs](specs/tools/fase-1/m1.2-regional-costs.spec.md) | tools | VERIFIED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-06-09 |
| [m1-3-stripe-escrow](specs/tools/fase-1/m1.3-stripe-escrow.spec.md) | payments | VERIFIED | legacy | legacy | legacy | legacy | legacy | critical | yes | 2026-06-09 |
| [m1-4-contracts](specs/tools/fase-1/m1.4-contracts.spec.md) | contracts | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [m1-4-documenso-envelope-adapter](specs/tools/fase-1/m1.4-documenso-envelope-adapter.spec.md) | contracts | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | NOT_VERIFIED |
| [m1-4-documenso-self-hosting](specs/tools/fase-1/m1.4-documenso-self-hosting.spec.md) | contracts | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | NOT_VERIFIED |
| [m1-4-dropbox-sign-fail-closed](specs/tools/fase-1/m1.4-dropbox-sign-fail-closed.spec.md) | contracts | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | NOT_VERIFIED |
| [m1-4-provider-verified-contract-execution](specs/tools/fase-1/m1.4-provider-verified-contract-execution.spec.md) | contracts | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | NOT_VERIFIED |
| [m1-4-signature-dispatch-outbox](specs/tools/fase-1/m1.4-signature-dispatch-outbox.spec.md) | contracts | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | NOT_VERIFIED |
| [m1-4-signature-interoperability](specs/tools/fase-1/m1.4-signature-interoperability.spec.md) | contracts | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | yes | NOT_VERIFIED |
| [m1-4-universal-signature-port](specs/tools/fase-1/m1.4-universal-signature-port.spec.md) | contracts | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | NOT_VERIFIED |
| [tools.lien-rights-management](specs/tools/fase-2/m2.1-lien-rights.spec.md) | legal | APPROVED | IN_PROGRESS | NOT_RUN | MERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-11-18 |
| [tools.anti-dispute-documentation](specs/tools/fase-2/m2.2-dispute-docs.spec.md) | evidence | APPROVED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-08-27 |
| [tools.weather-integration-alerts](specs/tools/fase-2/m2.3-weather.spec.md) | operations | APPROVED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-08-27 |
| [tools.multi-stage-releases](specs/tools/fase-3/m3.1-multi-stage-releases.spec.md) | payments | DEPRECATED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-19 |
| [m3-1-proactive-agents](specs/tools/fase-3/m3.1-proactive-agents.spec.md) | agents | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [m3-2-extended-metrics](specs/tools/fase-3/m3.2-extended-metrics.spec.md) | tools | VERIFIED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-06-09 |
| [m3-3-labor-calibration](specs/tools/fase-3/m3.3-labor-calibration.spec.md) | tools | VERIFIED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-06-09 |
| [m4-1-accounting](specs/tools/fase-4/m4.1-accounting.spec.md) | tools | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [m4-2-geo-permits](specs/tools/fase-4/m4.2-geo-permits.spec.md) | tools | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [m4-3-field-comms](specs/tools/fase-4/m4.3-field-comms.spec.md) | communications | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [m5-1-ml-risk](specs/tools/fase-5/m5.1-ml-risk.spec.md) | tools | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [m5-2-public-api](specs/tools/fase-5/m5.2-public-api.spec.md) | api | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [m5-3-monetization](specs/tools/fase-5/m5.3-monetization.spec.md) | tools | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [tools.materials-calculator](specs/tools/materials-calculator.spec.md) | tools | VERIFIED | legacy | legacy | legacy | legacy | legacy | low | yes | 2026-07-19 |
| [trust.worker-verification-tenant](specs/trust/worker-verification-tenant.spec.md) | trust | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-10-01 |
| [ui.admin-flows-remediation](specs/ui/admin-flows-remediation.spec.md) | ui | APPROVED | legacy | legacy | legacy | legacy | legacy | critical | no | 2026-08-14 |
| [ui-admin-flows](specs/ui/admin-flows.spec.md) | ui | DEPRECATED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [ui.admin-modular-navigation](specs/ui/admin-modular-navigation.spec.md) | ui | VERIFIED | COMPLETE | PASS | MERGED | DEPLOYED | ACTIVE | medium | yes | 2026-08-02 |
| [ui.audit-product-decisions](specs/ui/audit-product-decisions.spec.md) | product | DRAFT | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | no | 2026-10-04 |
| [ui.client-flows-remediation](specs/ui/client-flows-remediation.spec.md) | ui | APPROVED | legacy | legacy | legacy | legacy | legacy | critical | no | 2026-08-14 |
| [ui-client-flows](specs/ui/client-flows.spec.md) | ui | DEPRECATED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [ui.demo-sandbox](specs/ui/demo-sandbox.spec.md) | ui | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-07-12 |
| [ui.design-system-remediation](specs/ui/design-system-remediation.spec.md) | ui | REVIEW | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | no | 2026-10-04 |
| [ui.ecosystem-digital-twin-3d](specs/ui/ecosystem-digital-twin-3d.spec.md) | ui | APPROVED | COMPLETE | PASS | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-11-15 |
| [ui.ecosystem-twin-runtime-overlay](specs/ui/ecosystem-twin-runtime-overlay.spec.md) | ui | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-02 |
| [ui-smart-intake-flow](specs/ui/intake-flow.spec.md) | ui | VERIFIED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-06-09 |
| [ui.landing-personas](specs/ui/landing-personas.spec.md) | ui | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | low | yes | 2026-07-12 |
| [ui.localization-architecture](specs/ui/localization-architecture.spec.md) | ui | REVIEW | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-10-27 |
| [ui.mobile-admin-contractors](specs/ui/mobile-admin-contractors.spec.md) | ui | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-08-26 |
| [ui.mobile-admin-dashboard](specs/ui/mobile-admin-dashboard.spec.md) | ui | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-08-17 |
| [ui.mobile-admin-disputes-resolution](specs/ui/mobile-admin-disputes-resolution.spec.md) | ui | DRAFT | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | critical | no | 2026-08-26 |
| [ui.mobile-admin-disputes](specs/ui/mobile-admin-disputes.spec.md) | ui | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-08-17 |
| [ui.mobile-admin-labor-overview](specs/ui/mobile-admin-labor-overview.spec.md) | ui | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-08-19 |
| [ui.mobile-admin-reputation](specs/ui/mobile-admin-reputation.spec.md) | ui | IMPLEMENTED | COMPLETE | PASS | MERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-08-26 |
| [ui.mobile-admin-trust](specs/ui/mobile-admin-trust.spec.md) | ui | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-08-26 |
| [ui.mobile-admin-users](specs/ui/mobile-admin-users.spec.md) | ui | IMPLEMENTED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-08-26 |
| [ui.mobile-client-tab](specs/ui/mobile-client-tab.spec.md) | ui | IMPLEMENTED | COMPLETE | PASS | MERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-08-05 |
| [ui.mobile-product-consolidation](specs/ui/mobile-product-consolidation.spec.md) | ui | APPROVED | IN_PROGRESS | NOT_RUN | MERGED | NOT_DEPLOYED | INACTIVE | high | yes | 2026-11-24 |
| [ui.pro-flows-remediation](specs/ui/pro-flows-remediation.spec.md) | ui | APPROVED | legacy | legacy | legacy | legacy | legacy | critical | no | 2026-08-14 |
| [ui-pro-flows](specs/ui/pro-flows.spec.md) | ui | DEPRECATED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [ui.professional-quote-native](specs/ui/professional-quote-native.spec.md) | ui | REVIEW | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-22 |
| [ui.project-twin-3d](specs/ui/project-twin-3d.spec.md) | ui | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-02 |
| [ui.prometeo-html-theme](specs/ui/prometeo-html-theme.spec.md) | ui | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-20 |
| [ui.prometeo-mascot-3d](specs/ui/prometeo-mascot-3d.spec.md) | ui | APPROVED | COMPLETE | PASS | MERGED | DEPLOYED | ACTIVE | medium | yes | 2026-10-05 |
| [ui.prometeo-mobile-chat](specs/ui/prometeo-mobile-chat.spec.md) | ui | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-21 |
| [ui.prometeo-mobile-field-mode](specs/ui/prometeo-mobile-field-mode.spec.md) | ui | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-21 |
| [ui.prometeo-multimodal-workspace-p3a](specs/ui/prometeo-multimodal-workspace.spec.md) | ui | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | medium | yes | 2026-07-16 |
| [ui.prometeo-pdf-copy-i18n](specs/ui/prometeo-pdf-copy-i18n.spec.md) | ui | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-20 |
| [ui.prometeo-smooth-reply](specs/ui/prometeo-smooth-reply.spec.md) | ui | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | low | yes | 2026-12-20 |
| [ui.prometeo-unified-surface](specs/ui/prometeo-unified-surface.spec.md) | ui | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-20 |
| [ui-public-landing-operational-entry](specs/ui/public-landing-operational-entry.spec.md) | ui | VERIFIED | legacy | legacy | legacy | legacy | legacy | low | yes | 2026-06-10 |
| [ui.semse-hub](specs/ui/semse-hub.spec.md) | ui | IMPLEMENTED | legacy | legacy | legacy | legacy | legacy | low | yes | 2026-07-12 |
| [ui.two-quote-entrypoints](specs/ui/two-quote-entrypoints.spec.md) | ui | APPROVED | NOT_STARTED | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | no | 2026-12-26 |
| [ui-work-os-navigation-decision-intelligence](specs/ui/work-os-navigation-decision-intelligence.spec.md) | ui | VERIFIED | legacy | legacy | legacy | legacy | legacy | high | yes | 2026-06-09 |
| [ui.worker-job-twin-3d](specs/ui/worker-job-twin-3d.spec.md) | ui | APPROVED | COMPLETE | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-12-02 |
| [vision.sense-vision-field-library](specs/vision/sense-vision-field-library.spec.md) | vision | APPROVED | IN_PROGRESS | NOT_RUN | UNMERGED | NOT_DEPLOYED | INACTIVE | medium | yes | 2026-09-24 |

<!-- SPEC_INDEX:END -->

## Comandos

```text
pnpm spec:validate:strict
pnpm spec:index
pnpm spec:coverage
```

Editar metadata en cada spec, no la matriz generada.
