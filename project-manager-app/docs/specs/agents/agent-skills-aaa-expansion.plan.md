---
type: plan
feature: "Agent Skills AAA — expansión de 8 skills especializadas"
domain: "agents"
spec: "docs/specs/agents/agent-skills-aaa-expansion.spec.md"
version: "1.0"
status: "APPROVED"
branch: "feat/consolidate-contractor-agents-misc"
date: "2026-09-08"
---

# Plan técnico: Agent Skills AAA — expansión

> Prerrequisito: spec `APPROVED`. Prerrequisito técnico: `agents.agent-skills-aaa`
> implementado (`matchForAgent`/`agents: string[]` deben existir).

## 1. Snapshot de verdad

- Las 8 skills completas ya existen en `stash@{0}` (ver plan de
  `agents.agent-skills-aaa` §1 para la referencia completa del stash).
- Verificado: ninguna de las 8 existe hoy en `apps/api/skills/` de `main`.
  Dos fueron leídas en detalle (`inspecciones-campo-aaa` y, por
  transitividad de estructura, `arquitectura-cambio-aaa` de la spec base)
  — bien formadas, frontmatter completo, contenido orientado a evidencia
  observable.
- Este corte es casi puramente de contenido — 8 archivos `SKILL.md`
  nuevos, sin lógica nueva más allá de lo que ya construyó el corte base.

## 2. Constitution check

- [x] Spec aprobado antes de código.
- [x] Sin permisos ni endpoints nuevos.
- [x] Evidence/Payment Governance: no aplica.
- [x] Tests preceden implementación — Fase A.
- [x] Ninguna skill eleva autonomía, herramientas ni permisos.
- [x] Código, CI, merge, deploy y activación se miden por separado.

## 3. Arquitectura y autoridad

- **Módulos afectados (API):** ninguno de código — solo contenido nuevo
  bajo `apps/api/skills/*-aaa/`.
- **Contratos Zod:** ninguno.
- **ADR requerido:** no.

## 4. Datos y migración

No aplica.

## 5. Seguridad y política

- **Permisos:** ninguno nuevo.
- **Abuse cases:** contenido legal/financiero/de seguros
  (`seguros-riesgo-contratistas-aaa`) que se lea como asesoría profesional
  real — mitigado exigiendo que declare jurisdicción y límites
  explícitamente (spec §2).

## 6. Eventos, idempotencia y reconstrucción

No aplica.

## 7. Estrategia de implementación

### Fase A — Tests y contratos

- Verificar que las 8 skills nuevas pasan la validación estructural del
  loader (frontmatter completo, `agents` no vacío) — reusa la validación
  ya construida en el corte base, no una nueva.
- Test de conteo: el loader reporta el número correcto de skills activas
  tras agregar las 8 (contar contra el estado real de `main` en el momento
  de implementar, no asumir un número fijo).

### Fase B — Datos y dominio

No aplica.

### Fase C — API/BFF/UI

- 8 nuevos `apps/api/skills/<nombre>-aaa/SKILL.md`: `inspecciones-campo-aaa`,
  `seguridad-obra-aaa`, `ordenes-cambio-aaa`, `compras-materiales-aaa`,
  `seguros-riesgo-contratistas-aaa`, `cierre-calidad-obra-aaa`,
  `datos-migraciones-aaa`, `observabilidad-incidentes-aaa` — portados del
  stash, releídos para confirmar que siguen bien formados contra el loader
  ya implementado en el corte base (no copiados a ciegas).

### Fase D — Verificación local

- Tests de `apps/api` (skills) verdes, incluidos los del corte base.
- `pnpm typecheck`.
- `pnpm spec:validate:strict`, `pnpm spec:index`.

### Fase E — Integración

- Commit propio de este corte, en `feat/consolidate-contractor-agents-misc`.

### Fase F — Producción

- Smoke local: matching real para `Felix` y `backend-agent` contra al
  menos una de las 8 skills nuevas cada uno.
- **Rollback:** revertir el commit; sin flag, sin dato persistente.

## 8. Riesgos

| Riesgo | Probabilidad | Impacto | Mitigación | Señal de rollback |
|---|---|---|---|---|
| Una de las 8 skills queda con `agents` mal declarado y nunca se selecciona | media (contenido nuevo, fácil de escribir mal el frontmatter) | bajo (la skill simplemente no se usa, no rompe nada) | Test estructural explícito de las 8 antes de darlas por completas | Test de Fase A en rojo |
| El conteo de skills activas asumido (17→25) ya no coincide con el estado real de `main` | alta (main agrega contenido de forma independiente y rápida) | ninguno (es solo un número informativo) | No hardcodear el número esperado en el test — contar dinámicamente contra el directorio real | N/A |

## 9. Investigación externa

No aplica.

## 10. Gates antes de tareas

- [x] Archivos exactos identificados (§7 Fase C)
- [x] Migración y rollback definidos — N/A, documentado
- [x] Tests ordenados antes del código (Fase A antes de Fase C)
- [x] Canary/feature flag definidos — sin flag; canary = smoke local con Felix y backend-agent
- [x] Evidencia requerida para cada estado de entrega
- [x] Scope cabe en un cambio reversible
