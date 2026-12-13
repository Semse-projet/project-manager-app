---
id: "payments.job-start-payment-flows"
title: "Flujos de pago por proyecto y regla de inicio del trabajo (canStartJob)"
domain: "payments"
sdd_version: "2.0"
version: "0.2"
status: "APPROVED"
owner: "semse-core"
risk: "high"
code_status: "IN_PROGRESS"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "PENDING"
feature_flags:
  - "JOB_START_FUNDING_GATE_ENABLED"
production_evidence: []
related_files:
  - "packages/db/prisma/schema.prisma"
  - "apps/api/src/modules/jobs/jobs.service.ts"
  - "apps/api/src/modules/jobs/jobs.controller.ts"
  - "apps/api/src/modules/contracts/contracts.repository.ts"
  - "apps/api/src/modules/projects/projects.policy.ts"
  - "apps/api/src/modules/projects/projects.repository.ts"
  - "apps/api/src/modules/payments/payments.controller.ts"
  - "apps/api/src/modules/milestones/milestone-funding-view.ts"
  - "apps/web/app/(app)/worker/jobs/[jobId]/page.tsx"
  - "apps/web/components/projects/ProjectLifecycleProjectionPanel.tsx"
  - "apps/web/components/semse/EvidenceChecklistCard.tsx"
  - "packages/schemas/src/project.schema.ts"
related_tests:
  - "apps/api/test/job-start-readiness.test.ts"
  - "apps/api/test/job-transition-prerequisites.test.ts"
  - "tests/unit/worker-job-start-readiness.test.ts"
related_endpoints:
  - "GET /v1/jobs/:jobId/start-readiness"
  - "POST /v1/jobs/:jobId/transition"
  - "POST /v1/jobs/:jobId/contracts"
  - "GET /v1/jobs/:jobId/escrow"
related_events: []
related_agents: []
last_verified: "2026-12-12"
---

# Spec: Flujos de pago por proyecto y regla de inicio del trabajo

> SDD 2.0 aprobado por Samuel (2026-12-12, hora local). Autorizó implementar solo la Fase A. La Fase B y las extensiones están definidas o mapeadas, no autorizadas para implementación ni activación en este cambio. La Fase A en esta rama solo evalúa el contrato existente y no consulta balances ni introduce campos de Fase B.

**Pedido del owner (2026-12-12):** el negocio debe soportar distintos flujos de
pago según el proyecto y lo que acuerden cliente y profesional. Reglas pedidas
para "Iniciar trabajo":

1. El contrato firmado por ambas partes es obligatorio en todos los flujos.
2. El fondeo previo en escrow es obligatorio solo en los flujos que piden
   depósito o anticipo inicial.
3. El PRO nunca consulta montos ni saldos. La API le devuelve solo un booleano
   (`canStartJob` / `isInitialFundingMet`), calculado en el backend según el flujo.

También aprobó incluir aquí dos arreglos de robustez de la auditoría 2D
(hallazgos 3 y 7b).

## 1. Problema y resultado

**Para quién:** el profesional (PRO) que ejecuta el trabajo y el cliente que lo paga.

**Problema (verificado en `main` `2f6ae1c7`):**

- **Ningún PRO puede iniciar un trabajo desde la web.** En
  `/worker/jobs/[jobId]`, "Iniciar trabajo" solo se habilita si `escrowFunded`.
  - Ese valor sale de `GET /v1/jobs/:id/escrow`, que la API niega al PRO con 403.
    Es así por diseño: `canReadProjectFinancials` dice que "los saldos del
    escrow son solo de cliente y ops".
  - La página cae en `null` y muestra siempre "Esperando fondeo del cliente".
  - Aunque llegara la respuesta, el código lee `escrow.status` en el nivel
    superior, pero la API devuelve `{ escrow: { status }, totalDeposited, … }`.
  - Además, `EscrowStatus` no tiene `FUNDED` y nace `ACTIVE` antes de cualquier
    depósito. El estado no indica fondeo; solo las transacciones `DEPOSIT`
    confirmadas lo hacen.
  - Los logs de producción del 21-nov al 2-dic muestran esos 403 repetidos.
- **La regla de la web no coincide con la de la API.** La API
  (`jobs.service.ts`, `assertSignedContract`) solo exige contrato firmado por
  ambas partes para `ACCEPTED → IN_PROGRESS`. La web inventó un requisito más
  estricto que el PRO no puede comprobar.
- **No existe un modelo de "flujo de pago".**
  - `Job.budgetType` describe el presupuesto (FIXED / RANGE / TIME_AND_MATERIALS / hourly), no cómo se paga.
  - `Contract.termsJson` tiene `milestones[]` y `totalAmount`, sin calendario de fondeo.
  - `PaymentEscrow` solo guarda `totalAmount`, `holdbackPct` y `status`.
  - `PaymentTxn` registra DEPOSIT, RELEASE, HOLDBACK, FEE y REFUND.
  - Nada dice si un proyecto exige anticipo, fondeo total, por hito o ninguno.

**Resultado esperado:**

- Cada contrato declara un flujo de pago, acordado al firmar.
- El backend calcula una sola respuesta "¿se puede iniciar?" y la aplica en la
  transición y en la vista.
- El PRO recibe únicamente `canStartJob: boolean`; la UI muestra una guía general sin inferir el motivo ni el estado financiero.
- El cliente sigue viendo sus montos como hoy.

## 2. Alcance

### Incluido

**Fase A: corrige el bloqueo de hoy, sin migración.**

- Nueva función pura de backend `computeJobStartReadiness` (§5.2), única
  fuente de la regla.
- Nuevo endpoint `GET /v1/jobs/:jobId/start-readiness`, sin montos (§5.3).
- `/worker/jobs/[jobId]` deja de pedir `/escrow`. El botón y el mensaje salen
  de `start-readiness`.
- Contratos sin flujo declarado (todos los actuales): solo se exige contrato
  firmado, que es la regla actual de la API (§4, D1).
- Robustez (hallazgos 3 y 7b):
  - `ProjectLifecycleProjectionPanel` valida la respuesta con
    `projectLifecycleProjectionSchema` y muestra "Proyección no disponible".
  - `EvidenceChecklistCard` valida que `required` sea una lista y degrada solo
    la tarjeta.
  - Ninguno de los dos tumba la página.

**Fase B: flujos de pago, con migración aditiva.**

- Enum `PaymentFlowType` y campos en `Contract` (§5.1).
- El cliente propone el flujo al crear el contrato, o el PRO lo propone en su cotización. Queda en `termsJson.paymentTerms`,
  así que aparece en el PDF canónico, y el PRO lo acepta al firmar.
- La transición `ACCEPTED/AWARDED → IN_PROGRESS` aplica el fondeo inicial según
  el flujo, detrás de `JOB_START_FUNDING_GATE_ENABLED`.
- Cambios en `STATE_MACHINES.md` y `DOMAIN_INVARIANTS.md` (§6).
- La pantalla del cliente muestra el flujo y lo que falta para iniciar.

### Fuera de alcance

- Mecánica de cobro de cada flujo:
  - fondeo de hitos posteriores al primero;
  - liquidación del saldo contra entrega;
  - cortes semanales por horas.

  Este spec solo gobierna **el inicio**. Liberaciones y fondeo por hito siguen
  bajo `payments.escrow-release-command` y la vista de fondeo de #1254.
- Cambiar el flujo después de que alguien firmó. Para eso hay que generar un
  contrato nuevo, que es el mecanismo existente (`contract.superseded`).
- Override manual de OPS_ADMIN para saltarse el fondeo (D6).
- Exponer al PRO cualquier monto, saldo o porcentaje.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance | Puede | No puede |
|---|---|---|---|---|
| PRO de la org asignada | `jobs:read` + scope del recurso (org profesional del contrato o `Project.assignedProOrgId`) | Su trabajo | Leer solo `canStartJob`; iniciar si `canStartJob` | Ver montos, saldos, porcentajes ni el escrow (sigue 403) |
| Cliente (org del job) | `jobs:read`, `contracts:write` | Sus trabajos | Leer `start-readiness`; elegir el flujo al crear el contrato; ver montos por los endpoints de escrow existentes | Cambiar el flujo tras una firma |
| OPS_ADMIN | existentes | Tenant | Leer todo | Saltarse el gate (sin override en v1) |
| Otros | — | — | Nada: 404/403 como hoy | — |

- **Tenant boundary:** todas las consultas filtran por `tenantId` de la sesión.
- **Política de recurso:** `start-readiness` reutiliza la misma comprobación
  de tenant y recurso que el job y distingue lectura de permiso para iniciar. El cliente y Ops del alcance pueden consultar el indicador; el inicio conserva las restricciones por actor existentes.
  Un PRO de otra org recibe 404 y no se filtra si el job existe.
- **`privacyCritical`:** no. Los montos nunca salen hacia el PRO.

## 4. D1–D7 aprobadas

| Decisión | Regla |
|---|---|
| D1 | Contratos vigentes sin flujo: solo contrato activo firmado por ambas partes para iniciar; sin backfill, exigencia retroactiva ni bloqueo de trabajos en curso. |
| D2 | Propone el cliente al crear el contrato, o el PRO en su cotización. Se incorpora a los términos firmados; no se altera tras la primera firma y ambas lo sellan. Un cambio contractual exige nueva versión y firmas, no sobrescribir el pacto. |
| D3 | Hitos uno a uno: el primero por secuencia se fondea antes de iniciar. Hitos con fondeo integral: 100 % del total inicial y liberación parcial por hito bajo su política de liberación. |
| D4 | Anticipo fijo o porcentual (p. ej. 40/60); al crear el contrato se valida y persiste el importe calculado en centavos junto al tipo/valor pactados. El arranque consume ese importe firmado, no recalcula sobre totales mutables. |
| D5 | Solo fondos confirmados por el proveedor, conciliados y asignados al contrato, netos de débitos comprometidos. Pendiente, autorización de tarjeta, comprobante ACH/Wire o aprobación del reclamo no cuentan. |
| D6 | Sin excepción de Operaciones, ni desde UI ni desde la transición. No cambia quién puede hacer otras transiciones. |
| D7 | Los cinco flujos base cubren los casos 1–6. Las extensiones 7–9 componen el contrato y 10–15 definen un medio, fuente o plazo; no se convierten todos en valores de `PaymentFlowType`. |

### Catálogo D7 y fase

| # | Escenario | Mapeo y condición inicial | Fase |
|---|---|---|---|
| 1 | 100 % adelantado | `FULL_UPFRONT_ESCROW`: total firmado confirmado antes de iniciar. | B |
| 2 | Anticipo de materiales + saldo | `DEPOSIT_THEN_BALANCE`: anticipo fijo o porcentual en centavos; saldo contra entrega. | B |
| 3 | Hitos fondeados uno a uno | `MILESTONE_FUNDED / FIRST_MILESTONE`: primer hito. | B |
| 4 | Hitos con fondeo total | `MILESTONE_FUNDED / FULL_CONTRACT`: 100 %; liberación parcial gobernada por hito. | B |
| 5 | Contra entrega | `PAY_ON_DELIVERY`: firmas sin fondeo previo. | B |
| 6 | Horas/jornadas | `TIME_BASED`: firmas sin fondeo previo; cortes semanales/quincenales. Conciliar horas no ordena un pago. | B; conciliación por su propio spec |
| 7 | Retención de garantía | Modificador del flujo base: p. ej. 90 % al entregar y 10 % retenido 15–30 días. Reglas de liberación, disputas y vencimiento separadas; no altera el inicio por sí solo. | Extensión contractual/ledger |
| 8 | Iguala mensual | `RECURRING_RETAINER` como modalidad futura: ciclo, renovación, cancelación y eventual prepago por acuerdo. | Extensión recurrente |
| 9 | Órdenes de cambio | Adenda aprobada y trazable con importe/scope adicional. No reescribe firmas, no libera escrow y no vuelve a bloquear una obra ya iniciada. | Extensión Change Orders |
| 10 | Tarjeta Stripe | Medio de confirmación rápida tras captura/confirmación y asignación verificada; no confundir con abono bancario inmediato. | Integraciones |
| 11 | ACH | Medio asíncrono: no cuenta hasta liquidación confirmada y asignada. | Integraciones |
| 12 | Wire | Medio asíncrono para obras de alto valor; confirma el banco/proveedor y se concilia. | Integraciones |
| 13 | BNPL | Fuente financiada por un tercero: cliente paga a plazos; el fondeo requiere confirmar el total pactado y asignarlo al escrow, sujeto a elegibilidad del proveedor. | Integraciones/crédito |
| 14 | Reclamo de aseguradora | Fuente condicionada a desembolso: aprobación del reclamo no equivale a recepción/conciliación. | Integraciones/seguros |
| 15 | Net-15 / Net-30 | `CORPORATE_NET_TERMS`, plazo para empresas verificadas. Contrato firmado permite iniciar sin fondeo y se liquida según factura; no equivale a escrow financiado. | Crédito corporativo/facturación |

## 5. Contratos

### 5.1 Modelo de datos (Fase B, migración aditiva)

Mantener los cinco flujos base del catálogo. Propuesta de campos aditivos nullable:
`paymentFlowType`, `milestoneFundingMode` (solo en hitos), y
`initialFundingAmountCents` (solo para anticipo). Conservar la modalidad fija/porcentual
y el valor pactado dentro de `termsJson.paymentTerms` firmado. En anticipo, validar
entero positivo, no superior al total firmado, y redondeo monetario explícito en el plan
de Fase B. No inferir el flujo de `budgetType`; solo puede sugerirlo el formulario.
No activar requisitos para registros anteriores sin flujo.

### 5.2 Regla única: `computeJobStartReadiness` (pura, en `apps/api/src/modules/jobs/`)

Entrada: estado del job, firmas del contrato, `paymentFlowType`,
`initialFundingAmountCents`, modo de fondeo por hitos, total del contrato, monto del primer hito y sumas en
centavos de depósitos confirmados y débitos comprometidos.

| Flujo | Fondeo inicial exigido (centavos) |
|---|---|
| `FULL_UPFRONT_ESCROW` | `termsJson.totalAmount` |
| `DEPOSIT_THEN_BALANCE` | `initialFundingAmountCents` |
| `MILESTONE_FUNDED / FIRST_MILESTONE` | monto del hito de menor `sequence` |
| `MILESTONE_FUNDED / FULL_CONTRACT` | total firmado |
| `PAY_ON_DELIVERY`, `TIME_BASED`, `null` | 0 (no exige) |

- `contractSigned` = `signedClientAt` y `signedProAt` no nulos.
- `initialFundingRequired` = exigido > 0 **y** `JOB_START_FUNDING_GATE_ENABLED`.
- `isInitialFundingMet` = `null` si no se exige. Si se exige: confirmados −
  comprometidos ≥ exigido, en enteros (centavos), reutilizando la aritmética de
  `classifyMilestoneFunding`.
  - Datos no verificables (montos no enteros o negativos) → `false`, con motivo
    `funding_unverified`.
  - Falla cerrado.
- `canStartJob` = estado del job en `accepted`/`awarded` **y** `contractSigned`
  **y** (`!initialFundingRequired` **o** `isInitialFundingMet === true`).
- Motivos (`blockers`, en orden): `job_not_startable`, `contract_unsigned`,
  `initial_funding_pending`, `funding_unverified`.

La transición `ACCEPTED/AWARDED → IN_PROGRESS` llama a esta misma función
dentro del bloqueo de fila existente (`expectedFrom`). Responde 409 con el
primer motivo, así la vista y la escritura no pueden divergir. Reemplaza a
`assertSignedContract` y conserva su mensaje para `contract_unsigned`.

### 5.3 Endpoint `GET /v1/jobs/:jobId/start-readiness`

`@RequirePermissions("jobs:read")`, más el alcance del §3 y el límite global estándar de API. Respuesta (envoltorio `ok()`):

```json
{
  "canStartJob": false
}
```

- DTO cerrado: solo el booleano, incluyendo para PRO. Sin flujo, montos,
  saldo, porcentajes, IDs de transacción ni motivo financiero. El cliente
  mantiene sus endpoints financieros ya autorizados.
- Los motivos internos quedan en el backend; un rechazo de inicio usa 409
  sin información financiera protegida. No se amplía acceso a `/escrow`.
- BFF: `apps/web/app/api/semse/jobs/[jobId]/start-readiness/route.ts` con
  `fetchSemseDataForAuthenticatedRequest` (exige sesión firmada).

### 5.4 Web

En `/worker/jobs/[jobId]`:

- Se quitan `fetchJobEscrow` y `escrowFunded`, y se carga `start-readiness`.
- Botón y mensajes:

| Estado | Mensaje al PRO | Botón |
|---|---|---|
| `canStartJob: true` | Todo listo: puedes iniciar el trabajo. | Habilitado |
| `canStartJob: false` | El trabajo aún no está listo. Revisa el contrato y vuelve a comprobar. | Deshabilitado |
| error al cargar | No pudimos comprobar si puedes iniciar. | Deshabilitado; reintentar |

- Ante un 409 se vuelve a consultar `start-readiness`; no se deduce una causa financiera.

Pantalla del cliente (Fase B): el flujo en palabras y, si falta fondeo, el
monto pendiente, que el cliente sí puede ver.

## 6. FSM, eventos y reconstrucción

- **`STATE_MACHINES.md`**, condición de `ACCEPTED -> IN_PROGRESS`: "requiere base
  contractual mínima activa (contrato firmado por ambas partes) y, si el flujo
  de pago del contrato exige fondeo inicial, ese fondeo confirmado en escrow".
  No se agregan estados ni transiciones.
- **`DOMAIN_INVARIANTS.md`**:
  - "El inicio de un trabajo nunca depende de datos financieros que el actor no
    puede leer; el backend decide y expone solo el resultado".
  - "El flujo de pago forma parte de los términos firmados y no cambia tras una
    firma".
- **Eventos:** ninguno nuevo. El inicio sigue emitiendo `job.status_changed` y
  la auditoría `job.transition`. El flujo queda en los términos de
  `contract.generated`. Un inicio rechazado no emite evento, igual que hoy con
  `assertSignedContract`. Se loguea `job_start_blocked` con el motivo, sin montos.
- **Reconstrucción:** la respuesta es derivada (contrato + transacciones) y no
  se persiste.

## 7. Datos y migración

- **Fase A:** sin migración.
- **Fase B:** una migración aditiva (enum y columnas nullable en `Contract`),
  siguiendo el flujo de 4 pasos de `semse-prisma-workflow`. Rollback: las
  columnas se ignoran con el flag apagado; no se borran datos.

## 8. Observabilidad, despliegue y activación

- **Fase A:**
  - activa al desplegar, sin flag: corrige un bloqueo y aplica la regla actual
    de la API;
  - métrica en logs: `job_start_readiness` con `canStartJob` y el primer motivo.
- **Fase B:** `JOB_START_FUNDING_GATE_ENABLED` en `semse-API`, apagado por defecto.
  - Apagado: el flujo se guarda y se muestra, pero el inicio solo exige
    contrato firmado.
  - Encendido **[DUEÑO]**: se exige el fondeo inicial en los flujos que lo
    piden. Rollback: apagarlo.

## 9. Tests requeridos (primero en rojo)

- **Unitarios de `computeJobStartReadiness`:**
  - cada flujo con fondeo suficiente, insuficiente y cero;
  - débitos comprometidos que reducen lo disponible;
  - depósito `PENDING` que no cuenta;
  - montos no enteros que dan `funding_unverified`;
  - contrato sin firma;
  - estado de job no iniciable;
  - flag apagado que ignora el fondeo;
  - `null` tratado como solo contrato (D1).
- **API:**
  - `start-readiness` para PRO, cliente, OPS y org ajena (404);
  - la respuesta contiene solo `canStartJob`;
  - la transición devuelve 409 cuando el indicador indica que no puede iniciar (revalida al escribir);
  - el PRO sigue recibiendo 403 en `/escrow`.
- **Contrato (Fase B):**
  - validación de `initialFundingAmountCents` por flujo;
  - rechazo de cambio de flujo tras una firma;
  - el flujo aparece en `termsJson.paymentTerms`.
- **Web:**
  - la página del trabajador no referencia `fetchJobEscrow`;
  - false, carga/error y respuesta inválida dejan el botón deshabilitado;
  - el panel de proyección y la tarjeta de checklist degradan con una forma
    inválida (`data: []`, `required` ausente) sin romper la página.

## 10. Mapa de implementación

- **Fase A:**
  - `jobs/job-start-readiness.ts` (nuevo, puro);
  - `jobs.service.ts` (transición + método de lectura);
  - `jobs.controller.ts` (endpoint);
  - BFF nuevo;
  - `semse-api.ts` (`fetchJobStartReadiness`);
  - página del trabajador;
  - `ProjectLifecycleProjectionPanel.tsx`;
  - `EvidenceChecklistCard.tsx`.
- **Fase B:**
  - `schema.prisma` + migración;
  - `packages/schemas` (contrato);
  - `contracts.repository.ts` / `contracts.service.ts`;
  - formulario de contrato del cliente;
  - docs de FSM e invariantes.

## 11. Investigación externa

La Fase A no conecta proveedores. Para Fase B/Integraciones, contrastar [ACH](https://docs.stripe.com/payments/ach-direct-debit), [transferencias](https://docs.stripe.com/payments/bank-transfers), [BNPL](https://docs.stripe.com/payments/buy-now-pay-later) y [payouts manuales](https://docs.stripe.com/connect/manual-payouts). Stripe no presta un servicio jurídico de escrow; no confundir su confirmación con liquidación bancaria o cumplimiento legal.

## 12. Gates de cierre

- [x] Spec `APPROVED` por el owner, con D1–D7 resueltas.
- [x] Plan, tareas y checklist.
- [ ] Fase A: tests en rojo y luego en verde, CI verde, merge y deploy con autorización.
- [ ] Fase B: migración planificada aprobada, tests, CI, merge, deploy; activación del flag por el owner.

## 13. Distribución en SEMSE

| Superficie | Enlace y responsabilidad |
|---|---|
| Contratos, PDF y cotizaciones | [Contracts](../api/contracts.spec.md): mostrar flujo, modo, fechas y anticipo en términos firmados; origen cliente/PRO. |
| BuildOps, Worker web/móvil, Cliente y Command Center | [FSM](../../foundation/STATE_MACHINES.md) y [proyección](../operations/project-lifecycle-projection.spec.md): consumir un único gate backend; Worker sin datos financieros. |
| Escrow, conciliación, cobranzas y soporte | [Payments](../api/payments.spec.md), [límites de dominio](../../foundation/ESCROW_PAYMENTS_EVIDENCE_BOUNDARIES.md) y [escrow release](escrow-release-command.spec.md): inicio, fondeo y liberación son decisiones independientes. |
| Time Tracker | [Conciliación](../labor/weekly-reconciliation.spec.md): horas/cortes son entradas del contrato; no activan Plan 13 ni G6. |
| Marketplace, BuildOps y cambios de alcance | [Change Orders](../api/change-orders.spec.md): conservar la oferta y el contrato firmados; manejar diferencias como adendas. |
| Prometeo, agentes y notificaciones | Consumir solo decisiones permitidas por rol; no deducir saldos, iniciar, aprobar o liberar por consejo del agente. Revisar la guía `seguimiento-pagos` antes de ampliar su alcance. |
| Portal público, soporte y guías comerciales | Mencionar solo modalidades verificadas en la versión activa; diferenciar claramente ejemplos, capacidades futuras y fondos no confirmados. |
| Drive, ChatGPT, Planes y SDD | Enlazar este spec desde el mapa de destinos/índices de Escrow, BuildOps y Time Tracker; no duplicar el contrato ni compartir permisos. |
