---
type: plan
feature: "Contractor Flow — Fase 2: asignaciones, hitos con QA interno, órdenes de cambio y payouts"
domain: "buildops"
spec: "docs/specs/api/contractor-flow.spec.md"
version: "1.0"
status: "APPROVED"
branch: "feat/consolidate-contractor-agents-misc"
date: "2026-09-08"
---

# Plan técnico: Contractor Flow — Fase 2 (ejecución y cierre)

> Prerrequisito: spec `APPROVED`. Depende de
> `contractor-flow-identity-bidding` fusionado (necesita
> `ContractorOrgProfile`/`ContractorCrewMember`/`ContractorStructuredBid`
> ya en el schema y el service base ya extendido).

## 1. Snapshot de verdad

- Diseño e implementación completa ya existen en `stash@{0}` (misma
  procedencia que la Fase 1 — ver su plan §1).
- Esta fase cubre el corazón del control de calidad del spec: el gate de
  QA interno (`canPassContractorInternalQa`) y el reporte de verificación
  de evidencia compatible con AGT-001 (`verifyContractorMilestoneEvidence`)
  — es la parte de mayor riesgo de todo el dominio porque decide cuándo un
  hito queda "aprobable" por el cliente.
- `agt-001-verification-loop` es un agente relacionado (ver
  `related_agents` del spec) — el reporte de verificación debe seguir el
  mismo contrato de recomendación-no-decisión que ese agente ya usa en
  otros dominios (verificar contra `docs/specs/agents/verification-loop.spec.md`
  o equivalente antes de implementar, no asumir el formato).

## 2. Constitution check

- [x] Spec aprobado antes de código.
- [x] Tenant/org/ownership y RBAC: hereda los permisos de Fase 1
      (`contractors:read`/`contractors:write`), sin permisos nuevos.
- [x] Evidence/Payment Governance: **esta fase SÍ toca evidencia**
      (`ContractorMilestoneEvidence`) y **registros de pago** (aunque solo
      contables, `ContractorPayoutRecord.method: "external"`) — revisar
      contra `docs/foundation/DOMAIN_INVARIANTS.md` y confirmar que un
      `PayoutRecord` contable no pueda confundirse con un movimiento real
      de `EscrowService`/`PaymentsService` en ningún punto de la UI o
      respuesta de API (el spec es explícito: V1 no mueve dinero).
- [x] Audit/events: asignación, hito, evidencia, checklist y QA interno son
      auditables (spec §3).
- [x] Tests preceden implementación — Fase A, con énfasis especial en el
      gate de QA (es la garantía de negocio más sensible de este dominio).
- [x] No se expone secreto ni se agrega backend paralelo.
- [x] Código, CI, merge, deploy y activación se miden por separado.

## 3. Arquitectura y autoridad

- **Módulos afectados (API):** `apps/api/src/modules/contractor/*`
  (continúa la extensión de Fase 1).
- **Contratos Zod:** mismo archivo `contractor-flow.schema.ts` de Fase 1
  (ya integrado al barrel) — esta fase usa `Assignment`,
  `ContractorMilestone`/`ContractorEvidenceItem`,
  `ContractorMilestoneEvidenceVerification`, `ContractorChangeOrder`,
  `PayoutRecord`, `assignmentTransitions`, `contractorMilestoneTransitions`.
- **API/BFF/UI:** solo API.
- **ADR requerido:** no.

## 4. Datos y migración

- **Modelos Prisma de esta fase:** los 5 restantes —
  `ContractorAssignment`, `ContractorMilestone`,
  `ContractorMilestoneEvidence`, `ContractorChangeOrder`,
  `ContractorPayoutRecord`.
- **Migración:** agregar estos 5 modelos al `schema.prisma` ya actualizado
  por Fase 1; generar una migración nueva (`prisma migrate dev --name
  contractor_flow_execution_closeout`) sobre el estado post-Fase-1 — no
  reaplicar las SQL del stash.
- **Estrategia expand/contract:** pura expansión.
- **Compatibilidad hacia atrás:** total.
- **Rollback de código:** revertir el PR.
- **Rollback/forward-fix de datos:** `DROP TABLE` de las 5 tablas si hace
  falta.

## 5. Seguridad y política

- **Permisos:** hereda `contractors:read`/`contractors:write` de Fase 1.
  Confirmar si `OPS_ADMIN` necesita un permiso explícito adicional para
  verificar `trustStatus`/credenciales (spec §3 dice que usa permisos
  `ops:*` ya existentes — verificar cuál exactamente antes de implementar).
- **Tenant/org/resource scope:** lectura y mutación de hitos requiere
  además que la organización contratista activa sea la dueña del hito
  (`orgId` match), no solo el tenant (spec §3).
- **Step-up o aprobación humana:** el gate de QA interno
  (`canPassContractorInternalQa`) ES la aprobación humana explícita — no
  hay transición automática de `work_done` a `internal_qa_passed`. Esto es
  el corazón de esta fase, no un detalle secundario.
- **Abuse cases:** hito sin checklist completo o sin evidencia de campo
  intentando pasar QA (P3 del spec); checklist/evidencia mutados después de
  `internal_qa_passed` (caso borde del spec — deben quedar bloqueados,
  verificar que el service lo aplique, no solo el schema); asignación con
  transición inválida (ej. `proposed → completed` directo).

## 6. Eventos, idempotencia y reconstrucción

- FSM de esta fase: `assignmentTransitions`, `contractorMilestoneTransitions`.
- **Pendiente de decidir en esta fase (no resuelto en el diseño
  original):** si una transición de hito relevante para el cliente (ej.
  `client_approved`-elegible) debe emitir un evento de dominio consumible
  por `NotificationsService` — hoy el cliente no se entera de nada de este
  flujo salvo que abra la pantalla. Evaluar contra el catálogo de eventos
  existente (`docs/foundation/EVENT_CATALOG.md`) antes de inventar uno
  nuevo.

## 7. Estrategia de implementación

### Fase A — Tests y contratos

- Tests del gate de QA interno: checklist incompleto rechaza (P3);
  checklist completo pero solo evidencia `document` rechaza — se exige al
  menos una `photo`/`video`/`field_transcription` (P3); checklist +
  evidencia de campo completos permite `internal_qa_passed`.
- Test del reporte de verificación (`verifyContractorMilestoneEvidence`):
  devuelve `pass_ready` con `confidence` y razones, pero nunca decide la
  transición por sí mismo (P4) — el agente AGT-001 solo recomienda.
- Test de transición de asignación inválida (`assertContractorTransition`
  lanza error explícito).
- Test: checklist/evidencia mutados después de `internal_qa_passed` quedan
  bloqueados a nivel de service, no solo de schema.
- Test de boundary: hito de otro tenant/organización rechazado.

### Fase B — Datos y dominio

- Agregar los 5 modelos Prisma de esta fase (ver §4).
- Generar la migración nueva sobre el estado post-Fase-1.

### Fase C — API/BFF/UI

- `contractor.service.ts` — portar lógica de asignación de cuadrilla,
  hitos, gate de QA interno, verificación de evidencia, órdenes de cambio
  y payouts — método por método contra el archivo real (ya extendido por
  Fase 1), sin reemplazar.
- `contractor.controller.ts` — rutas nuevas: `assignments`, `milestones`,
  `change-orders`, `payouts`.
- Confirmar el permiso exacto de Ops para verificar trust/credenciales
  (ver §5) e integrarlo sin inventar uno nuevo si ya existe uno
  equivalente.

### Fase D — Verificación local

- `pnpm --filter @semse/api test:unit` verde, incluidos los tests de
  Fase 1 (sin regresión).
- `pnpm typecheck` limpio.
- `pnpm spec:validate:strict`, `pnpm spec:index`.

### Fase E — Integración

- Commit propio de esta fase, en `feat/consolidate-contractor-agents-misc`.

### Fase F — Producción

- **Esta fase SÍ requiere evidencia de producción completa antes de
  `VERIFIED`** (spec §8): un ciclo real completo — oferta → asignación →
  hito → QA interno → aprobación de cliente → payout registrado — con una
  organización contratista real de staging.
- **Rollback:** revertir el PR; `DROP TABLE` de las 5 tablas si ya se
  desplegó. Dado que esta fase toca evidencia y registros contables,
  confirmar antes de desplegar que ningún dato de evidencia real de
  cliente quedaría huérfano ante un rollback.

## 8. Riesgos

| Riesgo | Probabilidad | Impacto | Mitigación | Señal de rollback |
|---|---|---|---|---|
| Un hito pasa QA interno sin evidencia de campo real (solo documento) por un bug en la validación del gate | baja (el schema ya lo modela con un `.refine`, pero el service debe respetarlo también) | alto (rompe la garantía central de calidad del dominio) | Tests de Fase A cubren explícitamente el caso "solo documento" antes de tocar el service | Test de Fase A en rojo bloquea el commit |
| `ContractorPayoutRecord` se confunde en la UI/respuesta de API con un movimiento real de fondos | baja (el diseño ya lo marca como `method: external`, contable) | crítico si ocurriera (implicación financiera/legal) | Revisar explícitamente contra `DOMAIN_INVARIANTS.md` en Fase C antes de exponer el endpoint; nombrar el campo/respuesta sin ambigüedad | Revisión de constitution check (§2) antes de mergear |
| Checklist/evidencia mutable después de `internal_qa_passed` (bug de service, no de schema) | media (es un caso borde fácil de olvidar en el controller) | medio (invalida la auditoría del QA ya aprobado) | Test explícito de este caso borde en Fase A | Test de Fase A en rojo |

## 9. Investigación externa

No aplica.

## 10. Gates antes de tareas

- [x] Archivos exactos identificados (§7 Fase C)
- [x] Migración y rollback definidos (§4)
- [x] Tests ordenados antes del código (Fase A antes de Fase C), con énfasis en el gate de QA
- [x] Canary/feature flag definidos — sin flag; evidencia de producción real obligatoria antes de VERIFIED (ver §7 Fase F)
- [x] Evidencia requerida para cada estado de entrega
- [x] Scope cabe en un cambio reversible — 5 tablas nuevas, sin dato de producción todavía
