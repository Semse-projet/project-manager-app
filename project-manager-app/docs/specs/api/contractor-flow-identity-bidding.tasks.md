---
type: tasks
feature: "Contractor Flow — Fase 1: identidad, credenciales, cuadrilla y ofertas estructuradas"
domain: "buildops"
plan: "docs/specs/api/contractor-flow-identity-bidding.plan.md"
version: "1.0"
status: "IN_PROGRESS"
branch: "feat/consolidate-contractor-agents-misc"
date: "2026-09-08"
---

# Tareas: Contractor Flow — Fase 1 (identidad y oferta)

> `[ ]` pendiente · `[x]` completo · `[~]` bloqueado · `[P]` paralelizable.
> `contractor-flow-execution-closeout` depende de este corte.

## Fase 0 — SDD y verdad

- [x] [T-001] Spec `APPROVED` e indexado.
- [x] [T-002] Registrar estado de la rama — plan §1.
- [x] [T-003] Plan escrito y coherente con el spec.

## Fase 1 — Tests y contratos

- [ ] [T-010] `contractor-flow-schema.test.ts` re-ejecutado contra el
      schema integrado al barrel.
- [ ] [T-011] Test de boundary: organización no verificada o con
      credencial expirada intentando ofertar.
- [ ] [T-012] Test de boundary: oferta con line items != plan de hitos
      (rechazo por `.refine` antes de la base de datos).
- [ ] [T-013] Test de boundary: oferta/perfil sobre un job de otro tenant.

## Fase 2 — Datos y dominio

- [ ] [T-020] Agregar 6 modelos Prisma de esta fase a `schema.prisma`
      (`ContractorOrgProfile`, `ContractorCredential`,
      `ContractorCrewMember`, `ContractorStructuredBid`,
      `ContractorBidLineItem`, `ContractorBidMilestonePlan`).
- [ ] [T-021] Generar migración nueva (`prisma migrate dev --name
      contractor_flow_identity_bidding`) — no reaplicar las SQL del stash.
- [ ] [T-022] `pnpm db:generate` corrido tras la migración.

## Fase 3 — API/BFF/UI

- [ ] [T-030] `packages/schemas/src/contractor-flow.schema.ts` integrado
      al barrel `index.ts`.
- [ ] [T-031] `contractor.service.ts`: portar lógica de perfil, trust y
      credenciales — método por método contra el archivo real, sin
      reemplazar el archivo.
- [ ] [T-032] `contractor.service.ts`: portar lógica de cuadrilla.
- [ ] [T-033] `contractor.service.ts`: portar lógica de oferta
      estructurada (line items + plan de hitos).
- [ ] [T-034] `contractor.controller.ts`: rutas `org/profile`,
      `credentials`, `crew`, `bids` — sin tocar rutas de `leads`.
- [ ] [T-035] `packages/auth/src/rbac.ts`: `contractors:read`/
      `contractors:write` en los roles que correspondan (ver plan §5).

## Fase 4 — Verificación local

- [ ] [T-040] Tests de `apps/api` (contractor + leads existentes, sin
      regresión) verdes.
- [ ] [T-041] `pnpm typecheck` limpio.
- [ ] [T-042] `pnpm spec:index` corrido.
- [ ] [T-043] Spec actualizado a `code_status: COMPLETE` (parcial — Fase 1
      de 2; `status` del spec permanece `APPROVED` hasta cerrar Fase 2).

## Fase 5 — PR, CI y merge

- [ ] [T-050] Revisar diff y secretos antes de `git add`.
- [ ] [T-051] Commit propio de esta fase + push.
- [ ] [T-052] Esperar CI terminal y registrar `ci_status`.
- [ ] [T-053] Resolver review sin ampliar scope (sin asignaciones, hitos,
      QA, órdenes de cambio ni payouts — eso es Fase 2).
- [ ] [T-054] Fusionar y registrar SHA; actualizar `merge_status`.

## Fase 6 — Deploy y activación

- [ ] [T-060] Smoke manual: crear perfil de organización, subir
      credencial, verificarla como Ops, crear cuadrilla, crear oferta
      estructurada con line items y plan de hitos.
- [ ] [T-061] Confirmar que una organización sin credenciales vigentes no
      puede ofertar (P1 del spec) en un ambiente real.
- [ ] [T-062] Registrar `production_evidence` parcial — el cierre completo
      (`status: VERIFIED` del spec) espera a la Fase 2.

## Criterio de Done (de esta fase)

- [ ] Código completo y tests verdes
- [ ] CI `PASS`
- [ ] Merge `MERGED`
- [ ] Smoke manual de perfil+credenciales+cuadrilla+oferta confirmado
- [ ] `docs/SPEC_INDEX.md` actualizado
- [ ] `contractor-flow-execution-closeout` puede empezar
