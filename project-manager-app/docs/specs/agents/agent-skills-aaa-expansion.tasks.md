---
type: tasks
feature: "Agent Skills AAA — expansión de 8 skills especializadas"
domain: "agents"
plan: "docs/specs/agents/agent-skills-aaa-expansion.plan.md"
version: "1.0"
status: "IN_PROGRESS"
branch: "feat/consolidate-contractor-agents-misc"
date: "2026-09-08"
---

# Tareas: Agent Skills AAA — expansión

> `[ ]` pendiente · `[x]` completo · `[~]` bloqueado · `[P]` paralelizable.
> Depende de `agents.agent-skills-aaa` (matcher por agente).

## Fase 0 — SDD y verdad

- [x] [T-001] Spec `APPROVED` e indexado.
- [x] [T-002] Registrar estado de la rama — plan §1.
- [x] [T-003] Plan escrito y coherente con el spec.
- [~] [T-004] Bloqueado hasta que `agents.agent-skills-aaa` esté implementado.

## Fase 1 — Tests y contratos

- [ ] [T-010] Validación estructural de las 8 skills nuevas
      (frontmatter completo, `agents` no vacío).
- [ ] [T-011] Test de conteo dinámico de skills activas tras agregar las 8
      (sin número hardcodeado).

## Fase 2 — Datos y dominio

- [x] N/A — sin migración ni dominio nuevo.

## Fase 3 — API/BFF/UI

- [ ] [T-030] [P] `apps/api/skills/inspecciones-campo-aaa/SKILL.md`.
- [ ] [T-031] [P] `apps/api/skills/seguridad-obra-aaa/SKILL.md`.
- [ ] [T-032] [P] `apps/api/skills/ordenes-cambio-aaa/SKILL.md`.
- [ ] [T-033] [P] `apps/api/skills/compras-materiales-aaa/SKILL.md`.
- [ ] [T-034] [P] `apps/api/skills/seguros-riesgo-contratistas-aaa/SKILL.md`.
- [ ] [T-035] [P] `apps/api/skills/cierre-calidad-obra-aaa/SKILL.md`.
- [ ] [T-036] [P] `apps/api/skills/datos-migraciones-aaa/SKILL.md`.
- [ ] [T-037] [P] `apps/api/skills/observabilidad-incidentes-aaa/SKILL.md`.

## Fase 4 — Verificación local

- [ ] [T-040] Tests de `apps/api` (skills) verdes.
- [ ] [T-041] `pnpm typecheck` limpio.
- [ ] [T-042] `pnpm spec:index` corrido.
- [ ] [T-043] Spec actualizado a `code_status: COMPLETE`, `status: IMPLEMENTED`.

## Fase 5 — PR, CI y merge

- [ ] [T-050] Revisar diff y secretos antes de `git add`.
- [ ] [T-051] Commit propio de este corte + push.
- [ ] [T-052] Esperar CI terminal y registrar `ci_status`.
- [ ] [T-053] Resolver review sin ampliar scope.
- [ ] [T-054] Fusionar y registrar SHA; actualizar `merge_status`.

## Fase 6 — Deploy y activación

- [ ] [T-060] Smoke local: matching real para `Felix` y `backend-agent`.
- [ ] [T-061] Confirmar conteo real de skills activas tras el deploy.
- [ ] [T-062] Registrar `production_evidence`, `last_verified`,
      `status: VERIFIED`.

## Criterio de Done

- [ ] Código completo y tests verdes
- [ ] CI `PASS`
- [ ] Merge `MERGED`
- [ ] Smoke real confirmado para Felix y backend-agent
- [ ] `docs/SPEC_INDEX.md` actualizado
