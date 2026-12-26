---
type: plan
feature: "Contractor Flow — Fase 1: identidad, credenciales, cuadrilla y ofertas estructuradas"
domain: "buildops"
spec: "docs/specs/api/contractor-flow.spec.md"
version: "1.0"
status: "APPROVED"
branch: "feat/consolidate-contractor-agents-misc"
date: "2026-09-08"
---

# Plan técnico: Contractor Flow — Fase 1 (identidad y oferta)

> Prerrequisito: spec `APPROVED`. Primera de dos fases de implementación
> recomendadas por el propio spec (§"Nota de alcance") — esta fase es la
> base sin la cual la Fase 2 (ejecución y cierre) no tiene sentido.

## 1. Snapshot de verdad

- Diseño e implementación completa (schema Zod, controller, service,
  migraciones, tests) ya existen en `stash@{0}` de
  `/home/yoni/project-manager-app`, escritos 412 commits detrás de
  `origin/main`, nunca commiteados.
- Verificado: `apps/api/src/modules/contractor/` en `main` hoy solo tiene
  `ContractorLead` (CRM) y `contractor-estimate.service.ts` (sugerencia IA
  de line items) — ninguno de los modelos de esta fase existe. `model Org`
  no cambió de forma base desde que el diseño se escribió; el supuesto de
  "migración idempotente sobre `Org`" sigue siendo válido.
- Permisos `contractors:read`/`contractors:write` no existen hoy en
  `packages/auth/src/rbac.ts` — confirmado por grep.
- Las dos migraciones SQL del stash NO se reaplican tal cual — el
  `schema.prisma` de `main` cambió ~3452 líneas de forma independiente
  desde la base del stash. Se usan solo como referencia de columnas/índices
  ya diseñados.
- `contractor.service.ts`/`contractor.controller.ts` de `main` tienen
  lógica de leads/estimado que debe preservarse intacta — esta fase agrega
  rutas y métodos nuevos, no reemplaza el archivo.

## 2. Constitution check

- [x] Spec aprobado antes de código.
- [x] Tenant/org/ownership y RBAC definidos — spec §3; permisos nuevos
      identificados y pendientes de agregar a `rbac.ts` en esta fase.
- [x] Evidence/Payment Governance: sin superficie de evidencia ni pago en
      esta fase (eso es Fase 2 — hitos/evidencia/payouts).
- [x] Audit/events: perfil, trust, credencial, cuadrilla y oferta son
      auditables (spec §3) — usar el patrón de `AuditLog` ya existente en
      el resto de `apps/api`, no uno nuevo.
- [x] Tests preceden implementación — Fase A.
- [x] No se expone secreto ni se agrega backend paralelo.
- [x] Código, CI, merge, deploy y activación se miden por separado.

## 3. Arquitectura y autoridad

- **Módulos afectados (API):** `apps/api/src/modules/contractor/*`
  (extendido, no reemplazado), `packages/auth/src/rbac.ts`,
  `packages/db/prisma/schema.prisma`, `packages/schemas/src/*`.
- **Contratos Zod:** `packages/schemas/src/contractor-flow.schema.ts` —
  archivo nuevo (373 líneas ya escritas en el stash), integrado al barrel
  `packages/schemas/src/index.ts`. Esta fase usa: `ContractorOrgProfile`,
  `ContractorCredential`, `CrewMember`, `ContractorBid`/
  `ContractorBidLineItem`, `contractorBidTransitions`. Los tipos de
  `Assignment`/`ContractorMilestone`/`ChangeOrder`/`PayoutRecord` se
  incluyen en el mismo archivo de schema (es un solo archivo fuente) pero
  su lógica de servicio/controller queda para la Fase 2.
- **API/BFF/UI:** solo API — la pantalla web queda para un spec separado
  (spec §2, "Fuera de alcance").
- **ADR requerido:** no — extiende un módulo existente con el mismo patrón
  (`@Controller`/`@Injectable`/repository-vía-Prisma) que el resto de
  `apps/api`.

## 4. Datos y migración

- **Modelos Prisma de esta fase:** `ContractorOrgProfile`,
  `ContractorCredential`, `ContractorCrewMember`, `ContractorStructuredBid`,
  `ContractorBidLineItem`, `ContractorBidMilestonePlan` (6 de los 11
  modelos totales — los otros 5 son Fase 2).
- **Migración:** (1) agregar estos 6 modelos al `schema.prisma` actual,
  (2) `pnpm --filter @semse/db prisma migrate dev --name
  contractor_flow_identity_bidding` para generar una migración nueva y
  consistente, (3) usar las migraciones SQL del stash únicamente como
  referencia de columnas/índices, no para copiar-pegar.
- **Estrategia expand/contract:** pura expansión — 6 tablas nuevas, cero
  columnas nuevas en tablas existentes, cero backfill.
- **Compatibilidad hacia atrás:** total.
- **Rollback de código:** revertir el PR.
- **Rollback/forward-fix de datos:** `DROP TABLE` de las 6 tablas nuevas si
  hace falta — sin dato de producción todavía.

## 5. Seguridad y política

- **Permisos:** agregar `contractors:read`/`contractors:write` a
  `rbac.ts`. Decisión pendiente de confirmar contra el catálogo real de
  roles: `PRO` (admin de organización contratista) gana `contractors:write`
  y `contractors:read`; `WORKER` (cuadrilla) gana solo
  `contractors:read` acotado a sus propias asignaciones — si el modelo de
  permisos actual no soporta ese acotamiento por-recurso, documentarlo
  como límite conocido y resolverlo a nivel de query (filtrar por
  `crewMemberId = actor.userId`), no a nivel de permiso.
- **Tenant/org/resource scope:** todo modelo lleva `tenantId` directo;
  ownership de oferta/crew requiere además `orgId` de la organización
  contratista activa (spec §3).
- **Abuse cases:** organización sin `trustStatus: verified` o con
  credencial expirada intentando ofertar — bloqueado por
  `canContractorBid` antes de tocar la base de datos (P1 del spec); oferta
  cuyo total de line items no cuadra con el plan de hitos — bloqueado por
  el `.refine` de Zod antes de la base de datos (P2 del spec).

## 6. Eventos, idempotencia y reconstrucción

- FSM de esta fase: `contractorBidTransitions` únicamente.
  `assignmentTransitions`/`contractorMilestoneTransitions` son Fase 2.
- Sin eventos de dominio nuevos en esta fase — evaluar si conviene emitir
  uno cuando una oferta se crea (para que un futuro flujo de
  notificaciones al cliente lo consuma), pero no es requisito de cierre de
  esta fase.

## 7. Estrategia de implementación

### Fase A — Tests y contratos

- `contractor-flow-schema.test.ts` (ya escrito en el stash, 212 líneas) —
  re-ejecutar contra el schema integrado al barrel; cubre validación de
  contratos, guardas de transición de oferta, y la parte de gate de QA que
  toca esta fase (ninguna — eso es Fase 2, pero el archivo de test es
  compartido, verificar que no falle por depender de tipos de Fase 2 que
  aún no tienen service).
- Tests de boundary de esta fase: organización no verificada ofertando,
  oferta con line items != plan de hitos, oferta sobre un job de otro
  tenant.

### Fase B — Datos y dominio

- Agregar los 6 modelos Prisma de esta fase (ver §4).
- Generar la migración nueva.

### Fase C — API/BFF/UI

- `packages/schemas/src/contractor-flow.schema.ts` — integrar al barrel.
- `contractor.service.ts` — portar la lógica de esta fase (perfil, trust,
  credenciales, cuadrilla, oferta estructurada) del diff del stash,
  verificando línea por línea contra el archivo real de `main` — no
  reemplazar el archivo completo, la lógica de leads/estimado existente se
  preserva intacta.
- `contractor.controller.ts` — rutas nuevas: `org/profile`, `credentials`,
  `crew`, `bids`. No tocar las rutas de `leads` existentes.
- `packages/auth/src/rbac.ts` — permisos nuevos (ver §5).

### Fase D — Verificación local

- `pnpm --filter @semse/api test:unit` (o comando real del repo,
  confirmar) verde.
- `pnpm typecheck` limpio.
- `pnpm spec:validate:strict`, `pnpm spec:index`.

### Fase E — Integración

- Commit propio de esta fase, en `feat/consolidate-contractor-agents-misc`.

### Fase F — Producción

- Sin evidencia de producción requerida para cerrar esta fase por sí sola
  (el ciclo completo de negocio solo se puede probar con la Fase 2) —
  evaluar si vale la pena un smoke manual de "crear perfil + ofertar" antes
  de fusionar, o si se difiere al cierre conjunto de ambas fases.
- **Rollback:** revertir el PR; `DROP TABLE` de las 6 tablas si ya se
  desplegó.

## 8. Riesgos

| Riesgo | Probabilidad | Impacto | Mitigación | Señal de rollback |
|---|---|---|---|---|
| Portar `contractor.service.ts` como reemplazo completo en vez de una extensión, perdiendo la lógica de leads/estimado ya en producción en `main` | media (el diff del stash es de 813 líneas, fácil de aplicar mal) | crítico (rompería el CRM de leads real) | Portar método por método comparando contra el archivo real de `main`, nunca `git apply`/copiar el archivo entero | Cualquier test existente de `contractor.service.test.ts` (leads) en rojo |
| El modelo de permisos no soporta acotar `contractors:read` a "solo mis propias asignaciones" para cuadrilla | media | medio (una skill/miembro de cuadrilla vería ofertas/hitos que no le corresponden) | Resolver a nivel de query si el permiso no lo soporta (documentado en §5); test de boundary explícito | Test de boundary de "miembro de cuadrilla ve solo sus asignaciones" en rojo |

## 9. Investigación externa

No aplica.

## 10. Gates antes de tareas

- [x] Archivos exactos identificados (§7 Fase C)
- [x] Migración y rollback definidos (§4)
- [x] Tests ordenados antes del código (Fase A antes de Fase C)
- [x] Canary/feature flag definidos — sin flag; evidencia de producción diferida al cierre conjunto con Fase 2 (ver §7 Fase F)
- [x] Evidencia requerida para cada estado de entrega
- [x] Scope cabe en un cambio reversible — 6 tablas nuevas, sin tocar leads/estimado existentes
