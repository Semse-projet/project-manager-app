---
type: tasks
feature: "Agent Skills AAA — afinidad de skills por agente"
domain: "agents"
plan: "docs/specs/agents/agent-skills-aaa.plan.md"
version: "1.0"
status: "IN_PROGRESS"
branch: "feat/consolidate-contractor-agents-misc"
date: "2026-09-08"
---

# Tareas: Agent Skills AAA — afinidad por agente

> `[ ]` pendiente · `[x]` completo · `[~]` bloqueado · `[P]` paralelizable.
> `agents.agent-skills-aaa-expansion` depende de este corte.

## Fase 0 — SDD y verdad

- [x] [T-001] Spec `APPROVED` e indexado.
- [x] [T-002] Registrar estado de la rama — plan §1.
- [x] [T-003] Plan escrito y coherente con el spec.

## Fase 1 — Tests y contratos

- [x] [T-010] `skill-matcher.service.test.ts`: `matchForAgent` prioriza
      afinidad y excluye afinidades incompatibles.
- [x] [T-011] `skill-matcher.service.test.ts`: `matchForIntent`/`build` sin
      agente — no-regresión contra el comportamiento actual.
- [x] [T-012] Test del loader: `metadata.semse.agents` se lee correctamente
      junto a `tags`/`intents`/`related_skills` anidados.
- [x] [T-013] Test del loader: las 10 skills pre-existentes siguen
      parseando sin `agents` declarado (default `[]`) — no-regresión.

## Fase 2 — Datos y dominio

- [x] N/A — sin migración ni dominio nuevo.

## Fase 3 — API/BFF/UI

- [x] [T-030] `skill.types.ts`: `agents: string[]`, `version?`.
- [x] [T-031] `skill-loader.service.ts`: parser YAML anidado general,
      resolución de directorio configurable.
- [x] [T-032] `skill-matcher.service.ts`: `matchForAgent`, `buildForAgent`,
      `listForAgent` — 2026-10-26: `buildForAgent` y `listForAgent` no
      existían pese a estar testeados; el build de `apps/api` fallaba por
      esto. Se agregaron ambos métodos.
- [x] [T-033] Confirmar el punto real de integración en
      `developer-runtime/*` (leer código actual, no asumir) y adjuntar
      skills por paso — confirmado en `developer-runtime.service.ts`
      (`buildPlanForCategory` + `getCatalog`); además se corrigió un bug de
      tipos en `developer-runtime.controller.ts` (`workerComplete`/
      `workerFail`) donde `parsed.mission.plan` no normalizaba
      `skills` al default `[]` por ítem, rompiendo el build.
- [x] [T-034] `GET /v1/developer-runtime/catalog`: cada agente expone
      `skills: string[]` — cubierto por test, no verificado contra servidor
      real corriendo (ver T-061).

## Fase 4 — Verificación local

- [x] [T-040] Tests de `apps/api` (skills + developer-runtime) verdes —
      2026-10-26: `node ./scripts/run-tests.mjs` → 2195 pass, 0 fail, 8
      skipped (12 suites).
- [x] [T-041] `pnpm typecheck` limpio — limpio para `apps/api`
      (`tsc --noEmit` sin errores). `apps/web` falla, pero por causas
      preexistentes y ajenas a este spec: tipos de ruta `.next` obsoletos
      (páginas movidas por el grupo `(public)/`, fuera de este corte) y un
      bug no relacionado en `labor-tool-client.tsx:61`
      (`baseRate`/`BASE_RATES`). No se tocó `apps/web` en este corte.
- [x] [T-042] `pnpm spec:index` corrido — 123 specs indexados,
      `agents.agent-skills-aaa` y `agents.agent-skills-aaa-expansion` ahora
      aparecen en `docs/SPEC_INDEX.md`.
- [x] [T-043] Spec actualizado a `code_status: COMPLETE`,
      `status: IMPLEMENTED` — 2026-10-27: el dueño del repo aprobó
      explícitamente el spec en esta sesión (tras ver el build y los
      tests verdes). `status`/`code_status` actualizados; `last_verified`
      → `2026-10-27`. `ci_status`/`merge_status`/`deploy_status` no
      cambian — nada se commiteó todavía (ver Fase 5).

## Fase 5 — PR, CI y merge

- [x] [T-050] Revisar diff y secretos antes de `git add` — 2026-10-27:
      `grep` de patrones de credenciales sobre los 14 archivos de este
      corte, sin hallazgos. `docs/SPEC_INDEX.md` queda deliberadamente
      fuera de este commit: ya referencia specs no relacionados
      (`agent-skills-aaa-expansion`, `api.contractor-flow`) todavía sin
      commitear — se consolidará en el commit que los cierre a ellos.
- [x] [T-051] Commit propio de este corte — sin push (no solicitado).
- [ ] [T-052] Esperar CI terminal y registrar `ci_status`.
- [ ] [T-053] Resolver review sin ampliar scope (sin tools/permisos nuevos
      para ninguna skill).
- [ ] [T-054] Fusionar y registrar SHA; actualizar `merge_status`.

## Fase 6 — Deploy y activación

- [ ] [T-060] Smoke local: `matchForAgent` con un caso real para al menos
      un agente de cada dominio (backend, frontend, QA).
- [ ] [T-061] Confirmar que `GET /v1/developer-runtime/catalog` expone
      `skills` por agente en un ambiente real.
- [ ] [T-062] Registrar `production_evidence`, `last_verified`,
      `status: VERIFIED`.

## Criterio de Done

- [ ] Código completo y tests verdes
- [ ] CI `PASS`
- [ ] Merge `MERGED`
- [ ] Smoke real de `matchForAgent` y catálogo confirmado
- [ ] `docs/SPEC_INDEX.md` actualizado
