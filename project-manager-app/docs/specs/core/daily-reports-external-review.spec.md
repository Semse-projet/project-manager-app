---
id: "core.daily-reports-external-review"
title: "Registrar la revisión del dueño hecha fuera de SEMSE (piloto, T-11 opción A)"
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
  - "apps/api/src/modules/daily-reports/daily-reports.service.ts"
  - "apps/api/src/modules/daily-reports/daily-reports.controller.ts"
  - "apps/web/app/(app)/daily-report-panel.tsx"
  - "apps/web/app/(app)/external-review-box.tsx"
  - "apps/web/app/api/semse/daily-reports/[reportId]/external-review/route.ts"
related_tests:
  - "apps/api/test/daily-reports-external-review.test.ts"
related_endpoints:
  - "POST /v1/daily-reports/:reportId/external-review"
  - "GET /v1/daily-reports/:reportId/external-review"
related_events:
  - "daily_report.external_review_declared"
related_agents: []
last_verified: "2026-12-12"
---

# Spec: Registrar la revisión del dueño hecha fuera de SEMSE

> **APROBADO por el propietario el 12-12-2026 00:58 UTC** («Continúa con A»), sobre la
> opción A propuesta en el hilo: registro manual declarado por el encargado. Aprobar no
> autoriza fusionar, desplegar ni encender flags.

## 1. Problema y resultado

El dueño de la empresa piloto es la autoridad final sobre las horas (D-Y3), pero todavía
no tiene cuenta. Hoy su revisión ocurre fuera de SEMSE (en persona, por teléfono, en
papel o por correo) y no queda rastro en la plataforma.

Resultado: quien gestiona la empresa en SEMSE puede **declarar** que el dueño revisó un
parte publicado fuera de SEMSE, con el medio, la fecha y una nota. La plataforma muestra
y audita siempre **quién lo declaró**; nunca lo presenta como una aprobación o firma
digital del dueño.

## 2. Alcance

### Incluido

1. `POST /v1/daily-reports/:reportId/external-review` con
   `{ method: "IN_PERSON" | "PHONE" | "PAPER" | "EMAIL", reviewedOn: "AAAA-MM-DD",
   reviewerLabel, note? }`.
2. `GET /v1/daily-reports/:reportId/external-review` devuelve la declaración, si existe.
3. Evento de auditoría `daily_report.external_review_declared` (alta en
   `EVENT_CATALOG.md`); la declaración vive en `AuditLog` (sin migración).
4. En el panel del parte publicado: formulario corto para el gestor y el texto fijo
   «Revisión del dueño fuera de SEMSE, declarada por <persona> el <fecha>».

### Fuera de alcance

- Foto del papel firmado o archivos (evidencia etapa 2, Y7b).
- Confirmación del dueño por enlace de correo: es `labor.owner-email-confirmation`
  (#1267), que reemplazará esta fase manual cuando exista.
- Cambiar el estado del parte: la declaración no lo aprueba, no lo publica ni lo bloquea.

## 3. Actores, permisos y límites

| Actor | Puede | No puede |
|---|---|---|
| Gestor de cuadrillas vigente de la org del parte (`org:crews:manage`, membresía ACTIVE) | Declarar una vez por parte publicado y leerla | Declarar en otra org; declarar sobre un parte no publicado |
| Supervisor de la cuadrilla | Leer la declaración | Declarar |
| Trabajador / otra org | — | Leer ni declarar (404/403) |

- `reviewerLabel` (máx. 80) es un rol descriptivo («Dueño de la empresa»); la pantalla
  sugiere no escribir nombres propios.
- `note` máx. 500, sin caracteres de control. `reviewedOn` no puede ser futura ni anterior
  a la fecha del parte.
- La autoridad sale de la membresía en la org del parte (ADR-040).

## 4. Criterios de aceptación

- **AC-01.** Gestor declara sobre un parte PUBLISHED → 201 y una fila
  `daily_report.external_review_declared` con `declaredByUserId`, medio, fecha, etiqueta,
  nota y `contentHash` del parte.
- **AC-02.** Parte en DRAFT o REVIEWED → 409.
- **AC-03.** Segunda declaración del mismo parte → 409 (la primera no cambia).
- **AC-04.** Supervisor WORKER o trabajador declara → 403; otra org/tenant → 404.
- **AC-05.** `reviewedOn` futura o anterior a `reportDate` → 422; etiqueta o nota fuera de
  límites → 400.
- **AC-06.** La respuesta y la pantalla dicen «declarada por»; ningún campo se llama
  `approvedBy` ni atribuye la acción al dueño.
- **AC-07.** Flag `SEMSE_DAILY_REPORTS_ENABLED` apagado → 404.
- **AC-08.** Con T-02, las rutas llevan la capacidad `fieldops.daily-report`.

## 5. Datos

Sin migración. La declaración es la fila de auditoría (inmutable). La lectura busca la
última fila `daily_report.external_review_declared` con `entityType: "DailyReport"` y
`entityId` = id del parte, en el tenant del actor.

## 6. Tests

Unitarias del servicio (validaciones y permisos) e integración con Postgres (AC-01..AC-04).

## 7. Gates

PR en borrador con CI verde. Fusión y despliegue con OK aparte.
