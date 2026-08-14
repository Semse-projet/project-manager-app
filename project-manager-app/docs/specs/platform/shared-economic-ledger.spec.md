---
id: "platform.shared-economic-ledger"
title: "Shared Economic Ledger"
domain: "platform"
sdd_version: "2.0"
version: "1.0"
status: "DRAFT"
owner: "semse-core"
risk: "critical"
code_status: "NOT_STARTED"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - "packages/db/prisma/schema.prisma"
  - "apps/api/src/modules/payments/payment-governance.service.ts"
  - "apps/api/src/modules/payments/escrow-release.service.ts"
  - "docs/foundation/DOMAIN_INVARIANTS.md"
  - "docs/foundation/EVENT_CATALOG.md"
related_tests: []
related_endpoints: []
related_events:
  - "payment.funded"
  - "payment.released"
  - "payment.refunded"
  - "payment.reconciled"
related_agents: []
last_verified: "2026-08-14"
---

# Spec: Shared Economic Ledger

> Contrato ejecutable SDD 2.0. Esta spec permanece en `DRAFT`: no autoriza
> migraciones, cambios de release ni activación de dinero real.

## 1. Problema y resultado

**Para quién:** Payments Governance, operaciones financieras y dominios que
registran costos o ingresos (Payments, BuildOps, Agro y Labor Engine).

**Problema:** los movimientos económicos están repartidos entre transacciones
de Payments y modelos específicos; falta un contrato común que permita
reconciliación, reversals inmutables y reportes reproducibles sin crear un
segundo mecanismo de liberación de fondos.

**Resultado esperado:** cada movimiento económico relevante puede expresarse
como una transacción balanceada, idempotente y auditable, con moneda explícita,
fuente de dominio y referencia al efecto original.

## 2. Alcance

### Incluido

- cuentas económicas con tenant/org y moneda explícitos;
- transacciones con líneas de débito y crédito balanceadas;
- categorías para escrow, payables, receivables, fees, reservas, costos e
  ingresos;
- reversals inmutables vinculados a la transacción original;
- idempotencia, reconciliación y trial balance;
- adaptadores desde Payments, BuildOps, Agro y Labor Engine, después de
  aprobar contratos por dominio.

### Fuera de alcance

- sustituir Stripe, `Payment Governance` o `escrow-release.service.ts`;
- autorizar o ejecutar releases automáticamente;
- cambiar reglas fiscales, payout country gates o reparto de recompensas;
- backfill masivo de producción antes de definir compatibilidad y evidencia;
- exponer datos financieros cross-tenant.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance | Puede | No puede |
|---|---|---|---|---|
| Payments Governance | permiso financiero existente | tenant/org y recurso autorizado | registrar, reconciliar y auditar movimientos | liberar fondos por medio del ledger |
| OPS_ADMIN | permisos operativos existentes | tenant/org autorizado | consultar trial balance y corregir mediante reversal | editar líneas publicadas |
| Servicio de dominio | identidad de servicio y policy del dominio | recurso propio | proponer una transacción idempotente | escribir fuera de su tenant/org |
| Usuario final | permisos financieros explícitos | sus recursos | leer movimientos permitidos | ver cuentas o líneas de otros tenants |

- Tenant boundary: toda cuenta, transacción y línea porta tenant/org; las
  consultas filtran por policy antes de devolver datos.
- Ownership/resource policy: el dominio productor conserva autoridad sobre el
  hecho; el ledger sólo registra su efecto económico.
- Step-up o aprobación humana: se mantienen los gates actuales de Payments;
  registrar una línea no equivale a aprobar un release.
- Datos `privacyCritical`: identificadores de usuario y referencias de pago
  se minimizan y se redactan en logs.
- Requisitos de auditoría: actor, fuente, correlation/idempotency key,
  timestamp, moneda, monto y referencia al evento/outbox.

## 4. Escenarios y criterios de aceptación

### P1 — Registro balanceado de un movimiento

```gherkin
DADO un evento de dominio económico válido y una idempotency key nueva
CUANDO el adaptador registra la transacción
ENTONCES se persisten sus líneas en una operación atómica y debitos = creditos
Y la transacción queda vinculada al evento fuente y a su tenant/org
```

Casos borde:

- [ ] repetir la misma idempotency key devuelve el mismo resultado sin duplicar;
- [ ] una transacción desbalanceada se rechaza sin escrituras parciales;
- [ ] una moneda ausente o una cuenta cross-tenant se rechaza;
- [ ] un reversal crea una transacción nueva e inmutable, nunca edita la
  original;
- [ ] replay de outbox no duplica efectos.

### P1 — Reconciliación reproducible

```gherkin
DADO un rango de transacciones y una fuente de dominio autorizada
CUANDO OPS_ADMIN ejecuta reconciliación
ENTONCES el sistema reporta faltantes, duplicados, desbalances y diferencias
Y conserva un receipt auditable de la operación
```

## 5. Contratos

No se define API pública en esta fase. El primer slice debe aprobar un
contrato interno de escritura y lectura antes de exponer endpoints.

```yaml
ledger_transaction:
  tenantId: string
  currency: ISO-4217
  idempotencyKey: string
  source: { domain: string, eventType: string, eventId: string }
  lines:
    - accountId: string
      direction: DEBIT | CREDIT
      amountMinor: integer > 0
```

Invariante: la suma de débitos debe ser igual a la suma de créditos; montos
negativos y edición de transacciones publicadas están prohibidos.

## 6. FSM, eventos y reconstrucción

- Estado/FSM afectado: PaymentEscrow y estados de dominio que producen costo o
  ingreso; el ledger no muta la autoridad de esos FSM.
- Invariantes: `docs/foundation/DOMAIN_INVARIANTS.md` y
  `docs/foundation/STATE_MACHINES.md`.
- Eventos declarados: `docs/foundation/EVENT_CATALOG.md`; los eventos de
  Payments existentes son fuentes, no se duplican con nombres paralelos.
- Productor + outbox atómico: el registro se confirma junto con el receipt de
  dominio/outbox cuando el contrato del dominio lo permita.
- Consumidores + idempotencia: clave compuesta por tenant/org, fuente y
  idempotency key; duplicados son no-op seguro.
- Replay/rebuild: reconstruible desde eventos y transacciones inmutables,
  produciendo el mismo trial balance.
- DLQ/compensación: errores se envían a DLQ operable; la compensación financiera
  es un reversal aprobado, nunca un update destructivo.

## 7. Datos y migración

- Modelos Prisma: por definir en el plan; no asumir que `PaymentTxn` existente
  ya cumple double-entry.
- Migración: expand/contract, con índices por tenant/org, moneda, fuente y
  idempotency key.
- Backfill: sólo después de un inventario de datos y un reporte de diferencias;
  el primer slice puede empezar con nuevas transacciones.
- Compatibilidad hacia atrás: Payments conserva sus contratos y mecanismos de
  release durante la migración.
- Rollback/forward-fix: el esquema nuevo se desactiva por flag y se corrige con
  migración forward; nunca se borran transacciones publicadas.

## 8. Observabilidad, despliegue y activación

- Métricas/SLO: tasa de transacciones balanceadas, duplicados evitados,
  desbalances, edad de DLQ y diferencias de reconciliación.
- Logs/traces/correlation: sólo IDs no sensibles, con correlation y source
  event; payloads financieros completos no van a logs.
- Feature flags/allowlists: activación por tenant de prueba; sin activación
  global ni uso para releases en el primer slice.
- Evidencia requerida: pruebas de replay, trial balance y reconciliación sobre
  datos sintéticos y un canary no monetario.
- Señal de rollback: cualquier desbalance, cross-tenant read o duplicación
  detiene el consumidor y activa forward-fix/reversal auditado.
- Owner operativo: Payments Governance + semse-core.

## 9. Tests requeridos

- [ ] balance de débitos/créditos y moneda explícita;
- [ ] idempotencia, reintento y concurrencia;
- [ ] reversal inmutable;
- [ ] aislamiento tenant/org y permisos financieros;
- [ ] replay/rebuild y DLQ;
- [ ] reconciliación y trial balance reproducibles;
- [ ] compatibilidad con Payments sin cambiar releases;
- [ ] migración expand/contract y rollback/forward-fix.

## 10. Mapa de implementación

- API/Payments: `apps/api/src/modules/payments/` — sólo integración, sin
  duplicar autoridad de release.
- DB: `packages/db/prisma/schema.prisma` — pendiente de plan aprobado.
- Integraciones: BuildOps, Agro y Labor Engine — inventario y contratos
  pendientes.
- Tests: módulos de dominio y pruebas de integración PostgreSQL/Redis reales.

## 11. Investigación externa

- Pendiente para la fase de clarificación: tres fuentes primarias sobre
  double-entry, idempotencia y reconciliación aplicables a la implementación.
- Aplicado ahora: separación entre provider/payment governance y ledger;
  reversals inmutables, moneda explícita y balance obligatorio.
- Backlog: selección final de modelo de cuentas, política de period close y
  estrategia de backfill.
- Descartado: ledger paralelo dentro de Originator o dentro de Stripe Connect.

## 12. Gates de cierre

- [ ] Spec, plan, tasks, analyze y checklist coherentes.
- [ ] Contrato de cuentas y líneas aprobado por Payments Governance.
- [ ] Tests derivados del spec y verdes.
- [ ] `pnpm spec:validate:strict` verde.
- [ ] Migración reproducible y rollback/forward-fix documentado.
- [ ] CI `PASS`, PR fusionado y deployment terminal.
- [ ] Canary no monetario verificado por separado.
- [ ] Matriz y roadmap actualizados con evidencia.
- [ ] Sólo entonces cambiar a `APPROVED`/`IMPLEMENTED` según la etapa real.
