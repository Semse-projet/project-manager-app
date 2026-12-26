---
id: "core.daily-reports-export"
title: "Exportación del parte diario de cuadrilla (G1 N1, piloto #1152)"
domain: "core"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-core"
risk: "high"
code_status: "IN_PROGRESS"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags:
  - "SEMSE_DAILY_REPORTS_ENABLED"
production_evidence: []
related_files:
  - "apps/api/src/modules/daily-reports/daily-reports-export.ts"
  - "apps/api/src/modules/daily-reports/daily-reports.service.ts"
  - "apps/api/src/modules/daily-reports/daily-reports.controller.ts"
  - "apps/web/app/api/semse/crews/[crewId]/daily-reports/[reportDate]/export/route.ts"
  - "apps/web/app/(app)/daily-report-panel.tsx"
  - "apps/web/app/(app)/client/daily-reports/page.tsx"
related_tests:
  - "apps/api/test/daily-reports-export.test.ts"
  - "apps/api/test/pilot-fieldops-authz-integration.test.ts"
related_endpoints:
  - "GET /v1/crews/:crewId/daily-reports/:reportDate/export"
related_events:
  - "daily_report.exported"
related_agents: []
last_verified: "2026-12-11"
---

# Spec: Exportación del parte diario de cuadrilla

> **APROBADO por el propietario el 11-12-2026 03:52 UTC** con las recomendaciones:
> E-01 nombres, E-02 solo CSV, E-03 el trabajador no descarga, E-04 solo PUBLISHED.
> Borrador original: G4 P3 (6-12-2026). Depende de `core.daily-reports`, que sigue en
> `DRAFT` aunque su código ya está en `main`: esa SDD debe pasar a `APPROVED` antes o
> junto con esta. Aprobar el spec no autoriza fusionar, desplegar ni encender flags.

## 1. Problema y resultado

**Para quién:** el dueño o encargado de la empresa piloto.

**Problema:** el parte diario se genera, se revisa y se publica en SEMSE, pero no se
puede sacar de la aplicación. La empresa necesita entregarlo a su cliente o guardarlo
en su archivo sin copiarlo a mano (hueco G1 N1 de #1152).

**Resultado esperado:** un parte PUBLICADO se descarga como archivo cuyo contenido
coincide con la foto revisada y lleva su `contentHash`, de modo que quien lo recibe
puede comprobar que no cambió.

## 2. Alcance

### Incluido

- Descarga de un parte en estado `PUBLISHED` (E-04: no `REVIEWED`).
- Formato CSV (UTF-8, una fila por registro de tiempo) más un encabezado con empresa,
  cuadrilla, obra, fecha, zona horaria, quién generó, quién revisó y `contentHash`.
- PDF: fuera de esta ola (E-02).
- Evento de auditoría `daily_report.exported` (requiere alta en `EVENT_CATALOG.md`).

### Fuera de alcance

- Partes en `DRAFT` (no revisados): no se exportan.
- Conciliación semanal, nómina, facturación, escrow o pagos (Payment Governance, D-B).
- Envío por correo o enlaces públicos.
- Firma asimétrica del archivo (queda para una versión posterior, como en D-08).

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance | Puede | No puede |
|---|---|---|---|---|
| Gestor de cuadrillas | `org:crews:manage` | su Org | exportar partes publicados de su Org | exportar partes de otra Org o en DRAFT |
| Supervisor de la cuadrilla | supervisor vigente | su cuadrilla | exportar partes publicados de su cuadrilla | exportar otras cuadrillas |
| Trabajador | ninguno | — | — | exportar (E-03: 403) |

- Tenant boundary: el parte se busca por `tenantId` de la sesión y la membresía se revalida en cada llamada, igual que `core.daily-reports`.
- Ownership/resource policy: misma regla `requireCrewScope` que la lectura del parte.
- Step-up o aprobación humana: no; el parte ya fue revisado por otra persona.
- Datos `privacyCritical`: el snapshot solo tiene `userId`. El archivo lleva el nombre visible (`UserProfile.displayName`) y el `userId` (E-01, dato personal); nunca correos. Nunca se exportan coordenadas, `hourlyRate`, `currency` ni `location` del registro.
- Auditoría: cada exportación registra actor, parte, formato y `contentHash`.

## 4. Escenarios y criterios de aceptación

### P1 — Exportar un parte publicado

```gherkin
DADO un parte PUBLISHED de la cuadrilla C
CUANDO el gestor de cuadrillas de la Org pide la exportación CSV
ENTONCES recibe un archivo con una fila por registro del snapshot y el contentHash en el encabezado
Y queda un evento daily_report.exported en la auditoría
```

Casos borde:

- [ ] Parte en DRAFT → 409, sin archivo.
- [ ] Persona de otra Org o sin permiso → 404/403 sin revelar si el parte existe.
- [ ] Recalcular el hash del snapshot exportado da el mismo `contentHash`.
- [ ] Registro abierto: aparece sin horas, nunca como horas trabajadas.
- [ ] Flag `SEMSE_DAILY_REPORTS_ENABLED` apagado → 404.

## 5. Decisiones del propietario (resueltas 11-12-2026 03:52 UTC)

| ID | Pregunta | Decisión |
|---|---|---|
| E-01 | ¿El archivo muestra nombres de las personas o solo identificadores? | Nombres, porque el destinatario es el cliente de la obra; revisar como dato personal (Plan 4 D4-07, Plan 8). |
| E-02 | ¿CSV solo, o CSV y PDF? | CSV en la primera ola; PDF después. |
| E-03 | ¿El trabajador descarga su propia fila? | No en la primera ola. |
| E-04 | ¿Se exporta también un parte REVIEWED aún no publicado? | No: solo PUBLISHED. |

## 6. Pruebas previstas

- Unitarias del serializador CSV (orden estable, escapes, UTF-8).
- Integración con PostgreSQL real: permisos y aislamiento (mismo patrón que G2, PR #1233).
- E2E: extender `tests/e2e-semse/pilot-fieldops-journey.spec.ts` para descargar el parte publicado.

## 7. Contrato implementado (T-05)

- `GET /v1/crews/:crewId/daily-reports/:reportDate/export` → `text/csv; charset=utf-8`,
  `Content-Disposition: attachment`, cabeceras `x-semse-content-hash` (hash del snapshot)
  y `x-semse-export-sha256` (hash del archivo), `cache-control: no-store`.
- Errores: flag apagado o parte/cuadrilla inexistente o de otra Org/tenant → 404;
  sin alcance → 403; parte no `PUBLISHED` o snapshot que no coincide con su
  `contentHash` → 409.
- Formato `daily-report-export/1`: líneas `#` de cabecera (empresa, cuadrilla, obra,
  fecha, zona horaria, generó, revisó, publicado, `contentHash`), columnas
  `persona,userId,timeEntryId,inicio,fin,descansoMin,minutosTrabajados,estado,editado`,
  pie con filas y minutos de la cuadrilla. Celdas que empiezan por `= + - @` se prefijan
  con `'`. Un registro abierto sale con minutos vacíos y estado `ABIERTO`.
- Auditoría `daily_report.exported` con `format`, `contentHash`, `fileSha256`, `rows`.
- Web: BFF `apps/web/app/api/semse/crews/[crewId]/daily-reports/[reportDate]/export` y
  enlace de descarga en el panel del parte cuando está `PUBLISHED`.
- Con T-02 (`platform.tenant-capability-policy`), la ruta lleva
  `@TenantCapability("fieldops.daily-report")` al fusionar ambas ramas.
