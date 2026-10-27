---
id: "agents.agent-skills-aaa"
title: "Agent Skills AAA — afinidad de skills por agente"
domain: "agents"
sdd_version: "2.0"
version: "1.0"
status: "IMPLEMENTED"
owner: "semse-core"
risk: "medium"
code_status: "COMPLETE"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - apps/api/skills
  - apps/api/src/modules/skills/skill-loader.service.ts
  - apps/api/src/modules/skills/skill-matcher.service.ts
  - apps/api/src/modules/skills/skill.types.ts
  - apps/api/src/modules/developer-runtime
  - packages/schemas/src/developer-runtime.schema.ts
related_tests:
  - apps/api/test/skill-matcher.service.test.ts
  - apps/api/test/skill-loader.service.test.ts
  - apps/api/test/developer-runtime.service.test.ts
related_endpoints:
  - v1/ai-models/prometeo/chat
  - v1/developer-runtime/catalog
related_events: []
related_agents:
  - diagnostic-agent
  - architect-agent
  - backend-agent
  - frontend-agent
  - qa-agent
  - devops-agent
  - doc-agent
  - governance-agent
last_verified: "2026-10-27"
---

# Spec: Agent Skills AAA — afinidad de skills por agente

> Contrato ejecutable SDD 2.0. Código, CI, merge, deploy y activación se
> registran por separado; un deploy no demuestra activación ni verificación
> funcional.

**Procedencia:** el diseño y una implementación completa de este spec ya
existen, escritos por una sesión que trabajó 412 commits detrás de
`origin/main` y nunca sincronizó — el trabajo quedó únicamente en el
directorio de trabajo local, sin commitear ni fusionar. La sesión original
se auto-declaró `status: APPROVED`; eso no era una aprobación real, así que
el 2026-10-27 se revirtió aquí a `DRAFT` hasta que el dueño del repo la
aprobara. **Verificado en esa pasada:**
`apps/api/src/modules/skills/skill-matcher.service.ts` es el único de los
tres archivos de `skills/` que `main` tocó de forma independiente desde esa
base, y fue el mismo cambio trivial (quitar el tipo `LoadedSkill` sin usar)
que ya trae este spec — sin conflicto real. El puerto de este spec es,
hasta donde se pudo verificar, una aplicación directa, no una
reconciliación compleja.

**Aprobación real (2026-10-27):** el dueño del repo aprobó explícitamente
este spec en esta sesión, tras que la pasada anterior repara los 4 errores
de build que dejaba la implementación heredada (`SkillMatcherService`
sin `listForAgent`/`buildForAgent`; normalización de `skills` por ítem en
`developer-runtime.controller.ts`). Con build y tests verdes (ver
`docs/reportes/agent-skills-aaa-build-fix_2026-10-27.md`), `status` pasa a
`IMPLEMENTED` y `code_status` a `COMPLETE`. Sigue sin commitear, fusionar
ni desplegar — `ci_status`, `merge_status`, `deploy_status` y
`activation_status` no cambian hasta que ocurran de verdad.

## 1. Problema y resultado

**Para quién:** plataforma y operadores del Developer Runtime; agentes
(`diagnostic-agent`, `architect-agent`, `backend-agent`, `frontend-agent`,
`qa-agent`, `devops-agent`, `doc-agent`, `governance-agent`) que consumen
skills vía `SkillMatcherService`.

**Problema:** las skills se seleccionan hoy solo por intención (`intent`).
No expresan afinidad por agente, así que el Developer Runtime no puede
asignar procedimientos especializados a un paso concreto — todos los
agentes reciben el mismo contexto genérico, aunque el catálogo de skills
ya distingue dominios (arquitectura, backend, frontend, QA, DevOps,
documentación).

**Resultado esperado:** una skill puede declarar los agentes con los que
tiene afinidad (`metadata.semse.agents`); el matcher prioriza esa afinidad
sin romper la selección por intención existente; el catálogo del Developer
Runtime expone qué skills tiene cada agente.

## 2. Alcance

### Incluido

- `skill.types.ts`: `SkillFrontmatter`/`LoadedSkill` ganan `agents: string[]`
  (default `[]`); `version` pasa a opcional (no todas las skills existentes
  la declaran).
- `skill-loader.service.ts`: el parser YAML minimalista se reescribe para
  soportar anidamiento por indentación de forma general (hoy solo soporta
  un nivel fijo), necesario para leer `metadata.semse.agents` junto a
  `tags`/`intents`/`related_skills` ya existentes. También resuelve el
  directorio de skills contra `SEMSE_SKILLS_DIR`/`apps/api/skills` además
  del `skills/` relativo al cwd actual — necesario porque hoy asume una
  única ubicación fija.
- `skill-matcher.service.ts`: nuevo `matchForAgent(intent, agent, query?)` y
  `buildForAgent(...)` — filtra por agente cuando se pasa uno, prioriza
  coincidencia de agente (score +6, `matchedBy: "agent"`) por encima de
  intención sola, y **conserva sin cambios** el `matchForIntent`/`build`
  existentes para callers que no pasan agente. Nuevo `listForAgent(agent)`
  para el catálogo.
- Ningún endpoint nuevo — `POST /v1/ai-models/prometeo/chat` y
  `GET /v1/developer-runtime/catalog` ya existen; este spec solo cambia
  qué skills seleccionan internamente.

### Fuera de alcance

- No se agregan permisos ni endpoints nuevos.
- No se toca el límite de contexto (3 skills, 5.000 caracteres) — se
  conserva tal cual.
- No se eleva autonomía, herramientas ni policy de ningún agente — una
  skill orienta contexto, nunca autoriza una acción.
- El catálogo de 8 skills especializadas adicionales (inspecciones,
  seguridad de obra, órdenes de cambio, etc.) es
  `agents.agent-skills-aaa-expansion` (spec separado, depende de este).

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance | Puede | No puede |
|---|---|---|---|---|
| Agentes (`backend-agent`, `frontend-agent`, ...) | ninguno nuevo | catálogo interno de skills | Recibir contexto de skills afines a su rol | Obtener permisos, herramientas o autonomía adicionales por tener una skill afín |
| Operador (Developer Runtime) | permisos existentes de `developer-runtime/catalog` | catálogo | Ver qué skills tiene cada agente | — |
| Usuario final (Prometeo) | permisos existentes de `prometeo/chat` | — | Recibir conocimiento relevante del agente enrutado | Ver bloques internos de contexto |

- Tenant/org boundary: no aplica — las skills son contenido de plataforma,
  no datos de tenant.
- Step-up o aprobación humana: sin cambios; acciones financieras,
  contractuales o destructivas siguen bajo sus propias policies, ajenas a
  qué skill se inyectó.
- Datos `privacyCritical`: `false` para metadatos de catálogo (nombre,
  descripción, tags, agentes). El contenido sensible sigue sujeto al
  routing y policy existentes, sin cambios aquí.
- Requisitos de auditoría: ninguno nuevo — no hay mutación de dominio, solo
  selección de contexto en memoria.

## 4. Escenarios y criterios de aceptación

### P1 — Selección por agente

```gherkin
DADO una skill con agents: ["backend-agent"]
CUANDO se prepara un paso de Developer Runtime para backend-agent
ENTONCES el paso incluye esa skill
Y una skill exclusiva de frontend-agent no se asigna a ese paso
```

### P1 — Compatibilidad con skills existentes

```gherkin
DADO una skill sin agents declarados (o el matcher usado sin agente)
CUANDO se llama matchForIntent/build como hoy
ENTONCES el comportamiento no cambia frente al matcher actual
```

### P1 — Contexto acotado

```gherkin
DADO múltiples skills compatibles con un agente
CUANDO se construye el contexto vía buildForAgent
ENTONCES se conservan los límites existentes: máximo 3 skills, 5.000 caracteres
```

### P2 — Catálogo operativo

```gherkin
DADO el catálogo de GET /v1/developer-runtime/catalog
CUANDO un operador lo consulta
ENTONCES cada agente incluye los nombres de sus skills compatibles (listForAgent)
```

Casos borde:

- [ ] Skill con `agents` vacío o ausente — sigue siendo elegible para
      cualquier agente (no se excluye), solo no gana el bono de afinidad.
- [ ] `metadata.semse.agents` con nombres en distinta capitalización — el
      match es case-insensitive (`toLowerCase()` en ambos lados).
- [ ] Frontmatter YAML con anidamiento existente (`tags`/`intents`) —
      el parser reescrito debe seguir leyéndolo igual que hoy, sin
      regresión sobre las 10 skills ya activas.

## 5. Contratos

Sin contratos `/v1` nuevos.

```yaml
auth: required (heredado de prometeo/chat y developer-runtime/catalog)
permissions: [] # sin cambios
input_schema: sin cambios
output_schema:
  GET /v1/developer-runtime/catalog: cada agente gana `skills: string[]`
effects:
  audit_log: ninguno
  domain_event: ninguno
  sse: no aplica
  payment_governance: no aplica
```

### UI

No aplica — esto es infraestructura de agentes/backend, sin superficie de
usuario propia.

### Agente/Prometeo

```yaml
tools: [] # sin cambios — una skill no es una tool
input_schema: intent, agent?, query? (matchForAgent)
output_schema: SkillMatchResult[] (agents: string[] agregado a listAvailable/listForAgent)
source_citations_required: true
approval_policy: sin cambios — heredada de cada agente
forbidden_behavior:
  - Una skill no debe ampliar autonomía, herramientas ni permisos de ningún agente.
```

## 6. FSM, eventos y reconstrucción

- Estado/FSM afectado: ninguno — la asignación de skills no cambia estados
  de dominio ni del Agent Run.
- Invariantes: `docs/foundation/DOMAIN_INVARIANTS.md` — sin cambios.
- Eventos: ninguno nuevo.

## 7. Datos y migración

No aplica — sin modelos Prisma, sin migración. Los archivos `SKILL.md` no
son datos de aplicación.

## 8. Observabilidad, despliegue y activación

- Métricas/SLO: ninguna nueva.
- Feature flags: ninguno.
- Plan de canary: build + smoke de `apps/api` local; verificar
  `matchForAgent` con al menos un caso real por agente antes de considerar
  `VERIFIED`.
- Evidencia de producción requerida: confirmación de que
  `GET /v1/developer-runtime/catalog` expone `skills` por agente en un
  ambiente real antes de `VERIFIED`.
- Owner operativo: `semse-core`.

## 9. Tests requeridos

- [ ] Matcher: prioriza afinidad de agente y excluye afinidades
      incompatibles cuando se pasa `agent`.
- [ ] Matcher: `matchForIntent`/`build` sin agente se comportan igual que
      antes de este cambio (test de no-regresión).
- [ ] Loader: interpreta correctamente `metadata.semse.agents` junto a
      `tags`/`intents`/`related_skills` anidados existentes.
- [ ] Loader: las 10 skills pre-existentes siguen parseando sin `agents`
      declarado (default `[]`).
- [ ] Developer Runtime: cada paso de plan adjunta `skills` por agente.
- [ ] Catálogo: publica `skills: string[]` por agente sin exponer el
      cuerpo completo de cada skill.

## 10. Mapa de implementación

### API (`apps/api`)

- `src/modules/skills/skill.types.ts` — `agents: string[]`, `version?`.
- `src/modules/skills/skill-loader.service.ts` — parser YAML anidado
  general, resolución de directorio configurable.
- `src/modules/skills/skill-matcher.service.ts` — `matchForAgent`,
  `buildForAgent`, `listForAgent`.
- `src/modules/developer-runtime/*` — pasos de plan adjuntan skills por
  agente (verificar contra el código real de `developer-runtime` al
  implementar, no asumido desde el spec original).

### Tests

- `apps/api/test/skill-matcher.service.test.ts`
- `apps/api/test/developer-runtime.service.test.ts`

## 11. Investigación externa

No aplica.

## 12. Gates de cierre

- [ ] Spec enlazado por `pnpm spec:index`
- [ ] Spec, plan y tasks coherentes (plan/tasks del stash existen en
      formato antiguo — reescribir al formato actual junto con la
      aprobación de este spec, no antes)
- [ ] Tests derivados del spec y verdes
- [ ] `pnpm spec:validate:strict` verde
- [ ] CI `PASS`
- [ ] PR fusionado y SHA registrado
- [ ] `production_evidence` y `last_verified` actualizados
- [ ] Sólo entonces `status: VERIFIED`
