# Reporte G5 — Despliegue, smoke y rollback del piloto Field Operations

Fecha: 2026-12-06. Aprobación del propietario: P0–P5, 12:20 UTC (incluye apagar flags).
Propuesta en Drive: G5 (1qnp6LI883Qywtqf6UENX3W9Pxn4tWjk0vBnGfs2rphY).

## Evidencia (solo lectura)

- `main` = a01becfe. Procedencia T6: 1/5 releases verificadas por el gate
  (CI 47566085859 → Railway Deploy → Health Gate, 5-12 20:45 UTC; API ce4229a5).
- Ruleset "protect main branch": PR + revisión Copilot, sin borrado ni force-push,
  **sin required status checks**.
- Health Gate: `/v1/health`, `/api/semse/healthz` con `gitSha` y arranque del worker.
  Sin smoke autenticado.
- Flags del piloto en `semse-API` (nombres; valores no leídos por el agente):
  existen ORG_INVITATIONS, INVITED_REGISTRATION, INVITATION_EMAIL_DELIVERY, CREWS,
  TASK_ALLOCATION, DAILY_REPORTS; no existen LABOR_POLICY, WORKSITE_BINDING,
  GEOFENCE_POLICY.
- Logs HTTP: `GET /v1/crews/mine` → 200 entre 12-11 y 5-12 (cliente `node` = BFF).
  `crews.service.ts#assertEnabled` da 404 si el flag no es `"true"` ⇒ cuadrillas
  encendido en producción antes de G6.

## Recurrencia del incidente de procedencia (P2)

Registro para D10: entre 2026-11-30 13:39 UTC y 2026-12-01 14:16 UTC, `semse-web`
sirvió 7 SHAs antes de que su CI terminara (integración nativa GitHub→Railway
reconectada ~30-11 sin registro, deshaciendo T5). Desde 2026-12-02 01:59 UTC, cero
recurrencias. 2026-12-05 ~01:57 UTC: web y vision desconectados de la rama
(AUT-P12-T5R-01); los 4 servicios solo despliegan por el gate. Impacto: código no
validado servido en web durante ~25 h; sin incidente de datos conocido. T6 reinicia
el 5-12. Los comentarios de `railway-deploy.yml` se actualizan en este PR.

## Entregables de este PR

- `docs/runbooks/PILOT_FIELDOPS_ROLLOUT.md` (P4, P5).
- `docs/specs/platform/pilot-fieldops-smoke.spec.md` DRAFT (P3).
- Comentarios de `.github/workflows/railway-deploy.yml` (P2): sin cambio de lógica.
- Cambio de ruleset preparado (P1), **no aplicado**: ver abajo.

## P1 — Required status checks (aplicar tras T6, con OK aparte)

Añadir al ruleset "protect main branch" la regla `required_status_checks`
(estricta: no) con: `quality-gates`, `unit-coverage`, `e2e` (CI) y `secret-scan`,
`dependency-audit` (Security scans). No incluir `integration` ni
`pilot-fieldops-e2e`: tienen filtro de rutas o etiqueta y bloquearían PRs que no
los disparan. Cuándo: T6 cerrado (5 releases por el gate o ≈12-12).

## P0 — Flags

El propietario apaga en la app los flags en `true` (sin borrarlos) y despliega una vez.
Verificación del agente: `GET /v1/crews/mine` → 404 en logs tras el reinicio.
Resultado: pendiente al abrir el PR.
