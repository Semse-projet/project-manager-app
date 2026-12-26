---
type: tasks
feature: "Contractor Flow — Fase 2: asignaciones, hitos con QA interno, órdenes de cambio y payouts"
domain: "buildops"
plan: "docs/specs/api/contractor-flow-execution-closeout.plan.md"
version: "1.0"
status: "IN_PROGRESS"
branch: "feat/consolidate-contractor-agents-misc"
date: "2026-09-08"
---

# Tareas: Contractor Flow — Fase 2 (ejecución y cierre)

> `[ ]` pendiente · `[x]` completo · `[~]` bloqueado · `[P]` paralelizable.
> Depende de `contractor-flow-identity-bidding` fusionado.

## Fase 0 — SDD y verdad

- [x] [T-001] Spec `APPROVED` e indexado.
- [x] [T-002] Registrar estado de la rama — plan §1.
- [x] [T-003] Plan escrito y coherente con el spec.
- [~] [T-004] Bloqueado hasta que `contractor-flow-identity-bidding` esté
      fusionado (necesita `ContractorOrgProfile`/`ContractorCrewMember`/
      `ContractorStructuredBid` en el schema).

## Fase 1 — Tests y contratos

- [ ] [T-010] Gate de QA: checklist incompleto rechaza la transición a
      `internal_qa_passed`, con razón exacta.
- [ ] [T-011] Gate de QA: checklist completo + solo evidencia `document`
      rechaza — exige `photo`/`video`/`field_transcription`.
- [ ] [T-012] Gate de QA: checklist completo + evidencia de campo permite
      la transición.
- [ ] [T-013] `verifyContractorMilestoneEvidence`: devuelve `pass_ready`
      con `confidence`/razones sin decidir la transición por sí mismo.
- [ ] [T-014] Transición de asignación inválida lanza error explícito
      (`assertContractorTransition`).
- [ ] [T-015] Checklist/evidencia mutados después de `internal_qa_passed`
      quedan bloqueados a nivel de service.
- [ ] [T-016] Test de boundary: hito/asignación de otro tenant u
      organización rechazado.

## Fase 2 — Datos y dominio

- [ ] [T-020] Agregar 5 modelos Prisma de esta fase
      (`ContractorAssignment`, `ContractorMilestone`,
      `ContractorMilestoneEvidence`, `ContractorChangeOrder`,
      `ContractorPayoutRecord`) sobre el schema post-Fase-1.
- [ ] [T-021] Generar migración nueva (`prisma migrate dev --name
      contractor_flow_execution_closeout`).
- [ ] [T-022] `pnpm db:generate` corrido.

## Fase 3 — API/BFF/UI

- [ ] [T-030] `contractor.service.ts`: portar lógica de asignación de
      cuadrilla.
- [ ] [T-031] `contractor.service.ts`: portar lógica de hitos + gate de QA
      interno.
- [ ] [T-032] `contractor.service.ts`: portar `verifyContractorMilestoneEvidence`
      (contrato AGT-001).
- [ ] [T-033] `contractor.service.ts`: portar órdenes de cambio y payouts.
- [ ] [T-034] `contractor.controller.ts`: rutas `assignments`,
      `milestones`, `change-orders`, `payouts`.
- [ ] [T-035] Confirmar y cablear el permiso Ops real para verificar
      trust/credenciales (sin inventar uno nuevo si ya existe equivalente).

## Fase 4 — Verificación local

- [ ] [T-040] Tests de `apps/api` (contractor completo, Fase 1 + Fase 2)
      verdes, sin regresión.
- [ ] [T-041] `pnpm typecheck` limpio.
- [ ] [T-042] `pnpm spec:index` corrido.
- [ ] [T-043] Spec actualizado a `code_status: COMPLETE`,
      `status: IMPLEMENTED` (cierre del spec completo, ambas fases).

## Fase 5 — PR, CI y merge

- [ ] [T-050] Revisar diff y secretos antes de `git add`.
- [ ] [T-051] Commit propio de esta fase + push.
- [ ] [T-052] Esperar CI terminal y registrar `ci_status`.
- [ ] [T-053] Resolver review sin ampliar scope (sin sub-contratación, sin
      splits automáticos de pago — spec §2 "Fuera de alcance").
- [ ] [T-054] Fusionar y registrar SHA; actualizar `merge_status`.

## Fase 6 — Deploy y activación

- [ ] [T-060] Smoke manual: ciclo completo real — oferta → asignación →
      hito → QA interno → aprobación de cliente → payout registrado, con
      una organización contratista real de staging.
- [ ] [T-061] Confirmar que un `PayoutRecord` no se puede confundir con un
      movimiento real de fondos en ningún punto de la API/UI.
- [ ] [T-062] Registrar `production_evidence`, `last_verified`,
      `status: VERIFIED` del spec completo.

## Criterio de Done (cierre del spec completo)

- [ ] Código completo y tests verdes (Fase 1 + Fase 2)
- [ ] CI `PASS`
- [ ] Merge `MERGED`
- [ ] Ciclo real completo confirmado en staging
- [ ] `docs/SPEC_INDEX.md` actualizado
- [ ] `status: VERIFIED` en `docs/specs/api/contractor-flow.spec.md`
