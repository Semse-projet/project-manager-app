---
id: "payments.job-start-payment-flows"
title: "Flujos de pago por proyecto y regla de inicio del trabajo (canStartJob)"
domain: "payments"
sdd_version: "2.0"
version: "0.1"
status: "REVIEW"
owner: "semse-core"
risk: "high"
code_status: "NOT_STARTED"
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
related_tests: []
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

> Contrato ejecutable SDD 2.0 en **REVIEW**: es la propuesta de diseño que el
> owner pidió ("propón el diseño técnico antes de implementar"). No hay código.
> Tras su aprobación se generan plan, tareas y checklist. Código, CI, merge,
> deploy y activación se registran por separado.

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
- El PRO ve el motivo en palabras ("falta tu firma", "esperando el fondeo
  inicial del cliente"), nunca montos.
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
- El cliente elige el flujo al crear el contrato. Queda en `termsJson.paymentTerms`,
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
| PRO de la org asignada | `jobs:read` + scope del recurso (org profesional del contrato o `Project.assignedProOrgId`) | Su trabajo | Leer `start-readiness` (booleanos y motivos); iniciar si `canStartJob` | Ver montos, saldos, porcentajes ni el escrow (sigue 403) |
| Cliente (org del job) | `jobs:read`, `contracts:write` | Sus trabajos | Leer `start-readiness`; elegir el flujo al crear el contrato; ver montos por los endpoints de escrow existentes | Cambiar el flujo tras una firma |
| OPS_ADMIN | existentes | Tenant | Leer todo | Saltarse el gate (sin override en v1) |
| Otros | — | — | Nada: 404/403 como hoy | — |

- **Tenant boundary:** todas las consultas filtran por `tenantId` de la sesión.
- **Política de recurso:** `start-readiness` reutiliza la misma comprobación
  de alcance que la transición del job (`assertTransitionAuthorized`/ownership).
  Un PRO de otra org recibe 404 y no se filtra si el job existe.
- **`privacyCritical`:** no. Los montos nunca salen hacia el PRO.

## 4. Decisiones que pide al owner

| # | Decisión | Recomendación |
|---|---|---|
| D1 | Contratos existentes sin flujo (`paymentFlowType = null`) | Tratarlos como **solo contrato firmado**, la regla actual de la API. Exigir fondeo bloquearía todos los trabajos en curso: `payments.escrow-release-command` registraba `totalDeposited = 0` en producción (2026-10-12); hay que confirmarlo antes de activar. |
| D2 | Quién fija el flujo | El **cliente** al crear el contrato (ya es quien lo crea). El PRO lo acepta al firmar porque el flujo va en los términos firmados. |
| D3 | Requisito de inicio en `MILESTONE_FUNDED` | Fondeado el **primer hito** (menor `sequence`). |
| D4 | Anticipo de `DEPOSIT_THEN_BALANCE` | **Monto fijo** guardado en el contrato; en la UI del cliente puede ayudarse con un %. |
| D5 | Depósitos pendientes (3DS) | **No cuentan**: solo `DEPOSIT` con estado `SUCCEEDED`, menos débitos comprometidos (misma regla que `classifyMilestoneFunding`). |
| D6 | Override de OPS_ADMIN | **No en v1.** Si hace falta, otro spec con auditoría y doble aprobación. |
| D7 | Nombres de los flujos | Los de §5.1. Se aceptan otros si el negocio usa otros términos. |

## 5. Contratos

### 5.1 Modelo de datos (Fase B, migración aditiva)

```prisma
enum PaymentFlowType {
  FULL_UPFRONT_ESCROW   // 100 % fondeado en escrow antes de iniciar
  DEPOSIT_THEN_BALANCE  // anticipo (materiales) antes de iniciar; saldo contra entrega
  MILESTONE_FUNDED      // cada hito se fondea antes de trabajarlo; para iniciar, el primero
  PAY_ON_DELIVERY       // sin fondeo previo; pago contra entrega
  TIME_BASED            // por horas / corte semanal; sin fondeo previo
}

model Contract {
  // … campos actuales …
  paymentFlowType       PaymentFlowType?             // null = contrato anterior a este spec (D1)
  initialFundingAmount  Decimal?  @db.Decimal(12, 2) // solo DEPOSIT_THEN_BALANCE (D4)
}
```

- Las columnas son nullable, sin backfill y sin cambio en las filas existentes.
- Se escriben al crear el contrato y se copian a `termsJson.paymentTerms`, así
  que entran en el PDF canónico.
- El repositorio rechaza cambiarlas si `signedClientAt` o `signedProAt` no son null.
- Validación (Zod en `packages/schemas`):
  - `initialFundingAmount` es obligatorio y > 0 solo con `DEPOSIT_THEN_BALANCE`,
    y no puede superar `termsJson.totalAmount`;
  - en los demás flujos debe ser null.
- Sugerencia de UI, nunca automática: `budgetType` hourly o TIME_AND_MATERIALS
  propone `TIME_BASED`.

### 5.2 Regla única: `computeJobStartReadiness` (pura, en `apps/api/src/modules/jobs/`)

Entrada: estado del job, firmas del contrato, `paymentFlowType`,
`initialFundingAmount`, total del contrato, monto del primer hito y sumas en
centavos de depósitos confirmados y débitos comprometidos.

| Flujo | Fondeo inicial exigido (centavos) |
|---|---|
| `FULL_UPFRONT_ESCROW` | `termsJson.totalAmount` |
| `DEPOSIT_THEN_BALANCE` | `initialFundingAmount` |
| `MILESTONE_FUNDED` | monto del hito de menor `sequence` |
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

`@RequirePermissions("jobs:read")`, más el alcance del §3 y `@RateLimitTier`
estándar. Respuesta (envoltorio `ok()`):

```json
{
  "canStartJob": false,
  "contractSigned": true,
  "paymentFlowType": "DEPOSIT_THEN_BALANCE",
  "initialFundingRequired": true,
  "isInitialFundingMet": false,
  "blockers": ["initial_funding_pending"]
}
```

- Sin montos, saldos, porcentajes ni IDs de transacción, para ningún rol.
  El cliente ve montos por los endpoints de escrow de siempre.
- Hay un test que recorre la respuesta y falla si aparece cualquier número
  distinto de booleano o enum.
- BFF: `apps/web/app/api/semse/jobs/[jobId]/start-readiness/route.ts` con
  `fetchSemseDataForAuthenticatedRequest` (exige sesión firmada).

### 5.4 Web

En `/worker/jobs/[jobId]`:

- Se quitan `fetchJobEscrow` y `escrowFunded`, y se carga `start-readiness`.
- Botón y mensajes:

| Estado | Mensaje al PRO | Botón |
|---|---|---|
| `canStartJob` | "Todo listo: puedes iniciar el trabajo" | "Iniciar trabajo" |
| `contract_unsigned` | "Falta la firma del contrato" + enlace al contrato | deshabilitado |
| `initial_funding_pending` | "Esperando el fondeo inicial del cliente" (sin montos) | deshabilitado |
| `funding_unverified` | "No pudimos verificar el fondeo; reintenta en unos minutos" | deshabilitado |
| error al cargar | "No pudimos comprobar si puedes iniciar" + "Reintentar" | deshabilitado |

- Si la transición devuelve 409 (carrera), se muestra el motivo y se recarga
  `start-readiness`.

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
- **Fase B:** una migración aditiva (enum + 2 columnas nullable en `Contract`),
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
  - la respuesta no contiene números;
  - la transición devuelve 409 con el mismo motivo que la vista;
  - el PRO sigue recibiendo 403 en `/escrow`.
- **Contrato (Fase B):**
  - validación de `initialFundingAmount` por flujo;
  - rechazo de cambio de flujo tras una firma;
  - el flujo aparece en `termsJson.paymentTerms`.
- **Web:**
  - la página del trabajador no referencia `fetchJobEscrow`;
  - cada motivo muestra su mensaje;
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

No aplica: la regla es interna y sale de los datos propios del contrato y del escrow.

## 12. Gates de cierre

- [ ] Spec `APPROVED` por el owner, con D1–D7 resueltas.
- [ ] Plan, tareas y checklist.
- [ ] Fase A: tests en rojo y luego en verde, CI verde, merge y deploy con autorización.
- [ ] Fase B: migración planificada aprobada, tests, CI, merge, deploy; activación del flag por el owner.
