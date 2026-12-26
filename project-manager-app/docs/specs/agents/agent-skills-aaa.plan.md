---
type: plan
feature: "Agent Skills AAA — afinidad de skills por agente"
domain: "agents"
spec: "docs/specs/agents/agent-skills-aaa.spec.md"
version: "1.0"
status: "APPROVED"
branch: "feat/consolidate-contractor-agents-misc"
date: "2026-09-08"
---

# Plan técnico: Agent Skills AAA — afinidad por agente

> Prerrequisito: spec `APPROVED`.

## 1. Snapshot de verdad

- Diseño e implementación completa ya existen en `stash@{0}` de
  `/home/yoni/project-manager-app` (rama vieja `fix/quality-hardening-tools-rbac-web`,
  412 commits detrás de `origin/main`, nunca commiteados).
- Verificado: de los tres archivos que este spec modifica
  (`skill.types.ts`, `skill-loader.service.ts`, `skill-matcher.service.ts`),
  `main` solo tocó `skill-matcher.service.ts` de forma independiente desde
  la base (`c27eb60d`), y fue el mismo cambio trivial (quitar el tipo
  `LoadedSkill` sin usar) que ya trae el stash — sin conflicto real.
- Ninguna de las skills `-aaa` existe hoy en `apps/api/skills/` de `main`;
  no hay spec de skills indexada en `docs/SPEC_INDEX.md`.
- `agents.agent-skills-aaa-expansion` depende de este plan — no empieza
  hasta que `matchForAgent`/`buildForAgent`/`listForAgent` existan.

## 2. Constitution check

- [x] Spec aprobado antes de código.
- [x] Sin permisos ni endpoints nuevos — spec §3.
- [x] Evidence/Payment Governance: no aplica, dominio de contexto de
      agentes, sin mutación de dominio.
- [x] Tests preceden implementación — Fase A.
- [x] Ninguna skill eleva autonomía, herramientas ni permisos (spec §2,
      "Fuera de alcance").
- [x] Código, CI, merge, deploy y activación se miden por separado.

## 3. Arquitectura y autoridad

- **Módulos afectados (API):** `apps/api/src/modules/skills/*`,
  `apps/api/src/modules/developer-runtime/*` (solo el punto donde arma
  pasos de plan, verificar contra código real, no asumido).
- **Contratos Zod:** ninguno nuevo — `agents: string[]` se agrega a
  `SkillFrontmatter`/`LoadedSkill` (tipos internos, no schema Zod
  compartido en `packages/schemas`).
- **ADR requerido:** no — extiende un matcher existente con un parámetro
  opcional, sin cambiar su forma pública para callers que no lo usan.

## 4. Datos y migración

No aplica.

## 5. Seguridad y política

- **Permisos:** ninguno nuevo.
- **Tenant/org/resource scope:** no aplica — contenido de plataforma.
- **Abuse cases:** una skill declarando afinidad falsa con un agente para
  colarse en su contexto — mitigado porque la afinidad solo prioriza
  selección, nunca excluye a otras skills igualmente elegibles por
  intención, y no otorga ninguna capacidad nueva (spec §3, "No puede").

## 6. Eventos, idempotencia y reconstrucción

No aplica.

## 7. Estrategia de implementación

### Fase A — Tests y contratos

- `skill-matcher.service.test.ts`: `matchForAgent` prioriza afinidad y
  excluye afinidades incompatibles cuando se pasa `agent`; `matchForIntent`/
  `build` sin agente no cambian de comportamiento (no-regresión).
- Test del loader: `metadata.semse.agents` se lee junto a
  `tags`/`intents`/`related_skills` anidados existentes; las skills sin
  `agents` siguen parseando con default `[]`.

### Fase B — Datos y dominio

No aplica.

### Fase C — API/BFF/UI

- `skill.types.ts` — `agents: string[]` (default `[]`), `version` opcional.
- `skill-loader.service.ts` — parser YAML con anidamiento general (no un
  nivel fijo), resolución de directorio vía `SEMSE_SKILLS_DIR` además del
  relativo a cwd.
- `skill-matcher.service.ts` — `matchForAgent`, `buildForAgent`,
  `listForAgent`; `matchForIntent`/`build` intactos.
- `developer-runtime/*` — adjuntar skills por agente a cada paso de plan;
  confirmar el punto de integración exacto leyendo el código real antes de
  tocarlo (el spec original no lo fija con precisión).
- `GET /v1/developer-runtime/catalog` — cada agente gana `skills: string[]`.

### Fase D — Verificación local

- `pnpm --filter @semse/api test:unit -- --testPathPattern=skill` (o el
  runner de tests real del repo para `apps/api`, confirmar comando exacto).
- `pnpm typecheck`.
- `pnpm spec:validate:strict`, `pnpm spec:index`.

### Fase E — Integración

- Commit propio de este corte, en `feat/consolidate-contractor-agents-misc`.

### Fase F — Producción

- Build + smoke local de `apps/api`; confirmar `matchForAgent` con un caso
  real por agente antes de `VERIFIED`.
- **Rollback:** revertir el commit; sin flag, sin dato persistente.

## 8. Riesgos

| Riesgo | Probabilidad | Impacto | Mitigación | Señal de rollback |
|---|---|---|---|---|
| El parser YAML reescrito rompe el parseo de las 10 skills existentes (que no declaran `agents`) | media (es una reescritura del parser, no solo una extensión aditiva) | alto (rompería selección de skills en producción) | Test de no-regresión explícito contra las 10 skills existentes antes de tocar el loader | Cualquier test de Fase A en rojo bloquea el commit |
| El punto de integración real de `developer-runtime` no coincide con lo que el diseño original asumió | media (el spec lo marca explícitamente como no verificado) | bajo (aislado a esa fase, no afecta matcher/loader) | Leer el código real de `developer-runtime` antes de escribir el cambio, no copiar el diff original a ciegas | Test de Fase A para "cada paso adjunta skills" fallaría primero |

## 9. Investigación externa

No aplica.

## 10. Gates antes de tareas

- [x] Archivos exactos identificados (§7 Fase C)
- [x] Migración y rollback definidos — N/A, documentado
- [x] Tests ordenados antes del código (Fase A antes de Fase C)
- [x] Canary/feature flag definidos — sin flag; canary = smoke local con un caso real por agente
- [x] Evidencia requerida para cada estado de entrega
- [x] Scope cabe en un cambio reversible
