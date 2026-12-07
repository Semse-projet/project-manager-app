---
id: "agents.agent-skills-aaa-expansion"
title: "Agent Skills AAA — expansión de 8 skills especializadas"
domain: "agents"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-core"
risk: "low"
code_status: "NOT_STARTED"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - apps/api/skills
related_tests: []
related_endpoints:
  - v1/ai-models/prometeo/chat
  - v1/developer-runtime/catalog
related_events: []
related_agents:
  - Felix
  - Planner
  - Marta
  - Justus
  - Pulse
  - Prometeo
  - backend-agent
  - architect-agent
  - qa-agent
  - devops-agent
last_verified: "2026-09-08"
---

# Spec: Agent Skills AAA — expansión de 8 skills especializadas

> Contrato ejecutable SDD 2.0. Código, CI, merge, deploy y activación se
> registran por separado; un deploy no demuestra activación ni verificación
> funcional.

**Depende de:** `agents.agent-skills-aaa` (afinidad de skills por agente) —
sin esa base, `agents: [...]` en el frontmatter de estas 8 skills no tiene
efecto en el matcher.

**Procedencia:** igual que su spec base, el diseño y las 8 skills completas
ya existen, escritas por una sesión 412 commits detrás de `origin/main` que
nunca sincronizó. Se revierte el `status` auto-declarado `APPROVED` a
`DRAFT`. **Verificado en esta pasada:** ninguna de las 8 skills (ni las
otras 7 de la spec base) existe hoy en `apps/api/skills/` de `main` — el
directorio ahí está vacío de contenido `-aaa`; no hay spec de skills
indexada en `docs/SPEC_INDEX.md` tampoco. Se leyeron dos de las ocho skills
completas (`inspecciones-campo-aaa`, y por transitividad la estructura de
`arquitectura-cambio-aaa` de la spec base) — ambas bien formadas, con
frontmatter `metadata.semse.{tags,intents,related_skills,agents}` correcto
y contenido que exige evidencia observable en vez de afirmaciones vagas,
consistente con la tabla de "resultado observable" de este spec.

## 1. Problema y resultado

**Para quién:** los mismos agentes de la spec base, más los operativos de
campo/negocio: `Felix`, `Planner`, `Marta`, `Justus`, `Pulse`, `Prometeo`.

**Problema:** el catálogo inicial (7 skills de `agents.agent-skills-aaa`)
cubre gestión general de construcción e ingeniería de software, pero no
tiene procedimientos especializados para inspección de campo, seguridad
física, órdenes de cambio, compras, seguros, cierre de obra, migraciones de
datos ni respuesta a incidentes.

**Resultado esperado:** ocho skills nuevas y acotadas, cada una con
resultado observable verificable, afinidad de agente declarada, y sin
ampliar ningún permiso o policy existente.

## 2. Alcance

### Incluido

- 8 directorios nuevos bajo `apps/api/skills/`, cada uno con un
  `SKILL.md`: `inspecciones-campo-aaa`, `seguridad-obra-aaa`,
  `ordenes-cambio-aaa`, `compras-materiales-aaa`,
  `seguros-riesgo-contratistas-aaa`, `cierre-calidad-obra-aaa`,
  `datos-migraciones-aaa`, `observabilidad-incidentes-aaa`.
- El loader pasa de cargar 17 a 25 skills activas (7 de la spec base + 8 de
  esta expansión + las 10 pre-existentes ya modificadas por la spec base
  para declarar `agents` — verificar el conteo exacto contra el número real
  de skills en `main` al implementar, no asumir 17 como punto de partida
  fijo si main ya agregó otras skills desde julio).

### Fuera de alcance

- Sin endpoints, tablas, estados ni eventos nuevos.
- Sin cambios a los límites de contexto (3 skills, 5.000 caracteres).
- Sin ampliación de tools, RBAC, autonomía ni approvals — igual que la spec
  base, una skill orienta, no autoriza.
- Contenido legal, financiero o de seguros no sustituye asesoría
  profesional; debe declarar jurisdicción y límites cuando aplique (ver
  `seguros-riesgo-contratistas-aaa`).

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance | Puede | No puede |
|---|---|---|---|---|
| `Felix`, `Planner`, `Marta`, `Justus`, `Pulse`, `Prometeo`, agentes técnicos | ninguno nuevo | catálogo de skills | Recibir conocimiento especializado del dominio de campo/negocio afín | Ejecutar acciones financieras, contractuales, de producción o destructivas basándose solo en la skill — esas siguen requiriendo sus policies vigentes |

- Tenant/org boundary: no aplica.
- Step-up o aprobación humana: sin cambios; explícitamente, la skill de
  órdenes de cambio (`ordenes-cambio-aaa`) exige aprobación previa y
  trazabilidad como parte de su propio contenido, no como mecanismo nuevo
  de este spec.
- Datos `privacyCritical`: `false` para el contenido de las skills en sí.
- Requisitos de auditoría: ninguno nuevo.

## 4. Escenarios y criterios de aceptación

### P1 — Operaciones de campo

```gherkin
DADO un mensaje de revisión de evidencia enrutado a Felix
CUANDO el matcher carga conocimiento para ese agente
ENTONCES incluye inspección de campo y/o cierre de calidad
Y no inyecta procedimientos exclusivos de datos o DevOps
```

### P1 — Cambios de alcance y costo

```gherkin
DADO una consulta de contrato, pago o disputa
CUANDO el agente es Marta, Justus o Planner
ENTONCES la skill de órdenes de cambio puede seleccionarse
Y su contenido exige aprobación previa, trazabilidad y efecto económico explícito
```

### P1 — Ingeniería de plataforma

```gherkin
DADO un paso backend relacionado con migración o deploy
CUANDO Developer Runtime asigna skills
ENTONCES incluye la skill de datos y migraciones
Y no concede permisos de producción ni operaciones destructivas
```

### P1 — Incidentes

```gherkin
DADO un diagnóstico o deploy operado por diagnostic/devops/runtime
CUANDO se seleccionan skills
ENTONCES incluye observabilidad e incidentes
Y su contenido exige señales, mitigación, rollback y evidencia post-incidente
```

Casos borde:

- [ ] Una de las 8 skills nuevas sin `agents` correctamente declarado —
      falla la validación estructural, no se activa silenciosamente.
- [ ] Query que no matchea ninguna de las 8 skills nuevas — el matcher cae
      de vuelta al catálogo base sin error.

## 5. Contratos

Sin contratos `/v1` nuevos — reusa `POST /v1/ai-models/prometeo/chat` y
`GET /v1/developer-runtime/catalog` sin cambio de forma adicional al ya
descrito en `agents.agent-skills-aaa`.

### UI

No aplica.

## 6. FSM, eventos y reconstrucción

No aplica — sin FSM ni eventos nuevos, mismo razonamiento que la spec base.

## 7. Datos y migración

No aplica.

## 8. Observabilidad, despliegue y activación

- Métricas/SLO: ninguna nueva.
- Feature flags: ninguno.
- Plan de canary: verificar matching real para al menos `Felix` y
  `backend-agent` contra las 8 skills nuevas antes de `VERIFIED`.
- Evidencia de producción requerida: confirmar que el loader reporta 25
  skills activas (o el conteo real vigente en ese momento) tras el deploy.
- Owner operativo: `semse-core`.

## 9. Tests requeridos

- [ ] Las 8 skills nuevas pasan la validación estructural del loader
      (frontmatter completo, `agents` no vacío).
- [ ] El loader reporta el conteo correcto de skills activas tras agregar
      las 8.
- [ ] Matching real confirma selección de la skill correcta para `Felix` y
      `backend-agent` en al menos un caso cada uno.
- [ ] Sin cambios en los límites de contexto (3 skills, 5.000 caracteres)
      verificado con las 8 skills nuevas en el pool de candidatas.

## 10. Mapa de implementación

### API (`apps/api`)

- `apps/api/skills/inspecciones-campo-aaa/SKILL.md` — nuevo.
- `apps/api/skills/seguridad-obra-aaa/SKILL.md` — nuevo.
- `apps/api/skills/ordenes-cambio-aaa/SKILL.md` — nuevo.
- `apps/api/skills/compras-materiales-aaa/SKILL.md` — nuevo.
- `apps/api/skills/seguros-riesgo-contratistas-aaa/SKILL.md` — nuevo.
- `apps/api/skills/cierre-calidad-obra-aaa/SKILL.md` — nuevo.
- `apps/api/skills/datos-migraciones-aaa/SKILL.md` — nuevo.
- `apps/api/skills/observabilidad-incidentes-aaa/SKILL.md` — nuevo.

### Tests

- `apps/api/test/skill-matcher.service.test.ts` — ampliar con casos de las
  8 skills nuevas.

## 11. Investigación externa

No aplica — contenido derivado de práctica de construcción/operaciones
estándar, sin llamadas externas ni dependencias nuevas.

## 12. Gates de cierre

- [ ] Spec enlazado por `pnpm spec:index`
- [ ] Spec, plan y tasks coherentes (reescribir plan/tasks al formato
      actual junto con la aprobación, no antes)
- [ ] Tests derivados del spec y verdes
- [ ] `pnpm spec:validate:strict` verde
- [ ] CI `PASS`
- [ ] PR fusionado y SHA registrado
- [ ] `production_evidence` y `last_verified` actualizados
- [ ] Sólo entonces `status: VERIFIED`
