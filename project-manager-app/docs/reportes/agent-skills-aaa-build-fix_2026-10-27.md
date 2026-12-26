---
type: reporte
feature: "Agent Skills AAA — afinidad de skills por agente"
spec: "docs/specs/agents/agent-skills-aaa.spec.md"
tasks: "docs/specs/agents/agent-skills-aaa.tasks.md"
branch: "feat/consolidate-contractor-agents-misc"
date: "2026-10-27"
---

# Reparación del build — Agent Skills AAA (continuación de 2026-09-08)

## Contexto

Esta sesión retoma el directorio de trabajo exactamente donde quedó la
sesión del 2026-09-08 (ver `docs/reportes/roadmap_execution_2026-09-08.md` y
`docs/reportes/stash-misc-triage_2026-09-08.md`): mismos cambios sin commitear
en `feat/consolidate-contractor-agents-misc`, ningún commit nuevo entre
medio. 48 días sin actividad en este working tree.

## Hallazgo

`pnpm --filter @semse/api build` fallaba con 4 errores de TypeScript. El
trabajo de integración de `agents.agent-skills-aaa` (afinidad de skills por
agente en Developer Runtime) había quedado a medio terminar:

1. `developer-runtime.service.ts` (`getCatalog`) y su test
   (`developer-runtime.service.test.ts`) ya llamaban a
   `this.skillMatcher.listForAgent(...)`, pero `SkillMatcherService` nunca
   definió ese método — ni `buildForAgent`, también testeado en
   `skill-matcher.service.test.ts`.
2. `developer-runtime.controller.ts` (`workerComplete` y `workerFail`)
   asignaba `parsed.mission.plan ?? []` directamente al tipo esperado por
   `DeveloperRuntimeWorkerCompleteInput`/`...FailInput`. El campo
   `skills` de `developerRuntimeExecutionStepSchema` tiene
   `.default([])`, por lo que el tipo de salida de `parseWithSchema` para
   cada ítem del plan admitía `skills?: string[] | undefined` en vez de
   `string[]` — incompatible con el tipo que usa el resto del servicio.

El resto del código ya modificado (`skill-loader.service.ts` con el parser
YAML anidado y `SEMSE_SKILLS_DIR` configurable, `skill.types.ts` con
`agents: string[]`) estaba completo y correcto.

## Cambios de esta sesión

- `apps/api/src/modules/skills/skill-matcher.service.ts`: agregados
  `listForAgent(agent)` (skills cuyo `agents` declarado incluye al agente,
  case-insensitive) y `buildForAgent(intent, agent, query?)`
  (`matchForAgent` + `buildContextBlock`).
- `apps/api/src/modules/developer-runtime/developer-runtime.controller.ts`:
  en ambos endpoints de callback de worker, el `plan` parseado ahora se
  normaliza ítem por ítem (`skills: step.skills ?? []`) antes de pasar al
  servicio.
- `docs/specs/agents/agent-skills-aaa.tasks.md`: checkboxes de Fase 1, 3 y
  4 marcadas como completas con la evidencia de esta pasada. T-043 (flip de
  `status`/`code_status` en el spec) queda explícitamente sin marcar — ver
  "Gate de gobernanza" abajo.

Nada se tocó en `apps/web`, `packages/db`, RBAC, ni ningún archivo de los
otros grupos pendientes del triaje de 2026-09-08 (`ai-models.controller.ts`,
`rbac.ts`, `tools.service.ts`, las 3 páginas públicas) — siguen exactamente
como quedaron, sin empezar.

## Evidencia comprobada

| Capa | Comprobación | Resultado |
|---|---|---|
| Build API | `pnpm --filter @semse/api build` | Limpio, 0 errores (antes: 4 errores TS) |
| Tests API | `node apps/api/scripts/run-tests.mjs` | 2195 pass, 0 fail, 8 skipped, 12 suites |
| Typecheck API | `pnpm exec tsc --noEmit --project apps/api/tsconfig.json` (vía `pnpm typecheck`) | 0 errores |
| Typecheck Web | mismo comando, proyecto `apps/web` | Falla — preexistente, ajeno a este corte: tipos de ruta `.next` obsoletos para páginas movidas/eliminadas (`marketplace`, `pricing`, `signup`, varias rutas de `contractor`/`tracker`) y `labor-tool-client.tsx:61` (`baseRate` no declarado) |
| Specs | `pnpm spec:validate:strict` | 123 specs, 0 errores, 0 warnings (antes y después) |
| Índice | `pnpm spec:index` | 123 specs indexados; `agents.agent-skills-aaa` y `agents.agent-skills-aaa-expansion` ahora aparecen en `docs/SPEC_INDEX.md` (no estaban) |

## Gate de gobernanza — por qué no se cerró el spec ni se commiteó nada

El propio `docs/specs/agents/agent-skills-aaa.spec.md`, sección
"Procedencia", registra que una sesión previa se auto-declaró
`status: APPROVED` sin que eso constituya una aprobación real, y dice
explícitamente que se revierte a `DRAFT` hasta que el dueño del repo la
apruebe — pero el campo `status` en el frontmatter sigue diciendo
`"APPROVED"` (no se corrigió). `AGENTS.md` de este repo es explícito:
detenerse y completar el flujo SDD si el spec está `DRAFT` o `REVIEW`, no
inferir activación ni cierre desde código o build.

Esta sesión interpretó el encargo ("continúa donde te quedaste") como
reparar el build roto de trabajo ya escrito — no como autorización para
cerrar la spec. Por eso:

- Se marcaron como hechas las subtareas que son verificación objetiva
  (tests escritos y verdes, build limpio, índice corrido).
- **No** se cambió `status` ni `code_status` en el spec (T-043 queda
  pendiente).
- **No** se hizo `git add`/commit de nada — el repositorio sigue con los
  mismos archivos sin commitear que tenía al empezar esta sesión, más las
  dos correcciones de esta pasada encima.
- La expansión de 8 skills (`agents.agent-skills-aaa-expansion`) no se
  tocó: su propio spec tiene la misma nota de gobernanza y, además, ninguna
  de las 8 skills existe todavía en disco — es contenido de dominio nuevo
  (inspecciones de campo, seguridad de obra, seguros/riesgo, etc.) que
  conviene escribir después de resolver el gate de aprobación, no antes.

## Siguiente paso dependiente del operador

Confirmar si se aprueba `agents.agent-skills-aaa` (y, por extensión, su
expansión) para que esta sesión pueda: actualizar `status`/`code_status`
en el spec, hacer commit del corte ya verificado, y — sólo si también se
aprueba— continuar con las 8 skills de la expansión. Sin esa confirmación,
el trabajo queda reparado y verificado localmente pero intencionalmente
sin commitear.

El resto del estado documentado el 2026-09-08 no cambió: el gate de
producción F4 sigue abierto por falta de sesión Railway/`OPS_ADMIN`
autenticada, y los 4 merges manuales + 3 páginas públicas del triaje
"misc" siguen pendientes, sin tocar en esta pasada.
