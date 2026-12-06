---
id: "core.daily-reports-export"
title: "Exportación del parte diario de cuadrilla (G1 N1, piloto #1152)"
domain: "core"
sdd_version: "2.0"
version: "0.1"
status: "DRAFT"
owner: "semse-core"
risk: "high"
code_status: "NOT_STARTED"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags:
  - "SEMSE_DAILY_REPORTS_ENABLED"
production_evidence: []
related_files:
  - "apps/api/src/modules/daily-reports/daily-reports.service.ts"
  - "apps/api/src/modules/daily-reports/daily-reports.controller.ts"
  - "apps/web/app/(app)/client/daily-reports/page.tsx"
related_tests: []
related_endpoints: []
related_events: []
related_agents: []
last_verified: "2026-12-06"
---

# Spec: Exportación del parte diario de cuadrilla

> Borrador (G4 P3, aprobado por el propietario el 6-12-2026 02:00 UTC). No autoriza
> código. Depende de `core.daily-reports`, que sigue en `DRAFT` v0.1 aunque su código
> ya está en `main`: esa SDD debe pasar a `APPROVED` antes o junto con esta.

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

- Descarga de un parte en estado `PUBLISHED` (y, a decidir, `REVIEWED`).
- Formato CSV (UTF-8, una fila por registro de tiempo) más un encabezado con empresa,
  cuadrilla, obra, fecha, zona horaria, quién generó, quién revisó y `contentHash`.
- PDF de una página con los mismos datos (decisión abierta E-02).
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
| Trabajador | ninguno | — | — | exportar (E-03 decide si ve su propia fila) |

- Tenant boundary: el parte se busca por `tenantId` de la sesión y la membresía se revalida en cada llamada, igual que `core.daily-reports`.
- Ownership/resource policy: misma regla `requireCrewScope` que la lectura del parte.
- Step-up o aprobación humana: no; el parte ya fue revisado por otra persona.
- Datos `privacyCritical`: el snapshot solo tiene `userId`. Exportar nombres o correos es dato personal (decisión E-01). Nunca se exportan coordenadas, `hourlyRate`, `currency` ni `location` del registro.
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

## 5. Decisiones abiertas para el propietario

| ID | Pregunta | Recomendación |
|---|---|---|
| E-01 | ¿El archivo muestra nombres de las personas o solo identificadores? | Nombres, porque el destinatario es el cliente de la obra; revisar como dato personal (Plan 4 D4-07, Plan 8). |
| E-02 | ¿CSV solo, o CSV y PDF? | CSV en la primera ola; PDF después. |
| E-03 | ¿El trabajador descarga su propia fila? | No en la primera ola. |
| E-04 | ¿Se exporta también un parte REVIEWED aún no publicado? | No: solo PUBLISHED. |

## 6. Pruebas previstas

- Unitarias del serializador CSV (orden estable, escapes, UTF-8).
- Integración con PostgreSQL real: permisos y aislamiento (mismo patrón que G2, PR #1233).
- E2E: extender `tests/e2e-semse/pilot-fieldops-journey.spec.ts` para descargar el parte publicado.
