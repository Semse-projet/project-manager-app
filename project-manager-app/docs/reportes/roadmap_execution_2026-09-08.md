# Ejecución del roadmap — 2026-09-08 (America/New_York)

## Objetivo y alcance

Completar el roadmap maestro `ROADMAP.md` respetando el orden y los gates del
programa `platform.production-convergence-f3-f9`. Esta pasada prepara el cierre
F4 y reconcilia evidencia; el roadmap completo permanece abierto.

Se conservan los cambios locales de contractor/skills/developer-runtime,
incluidos cambios concurrentes observados durante la revisión. No se incorporan
como trabajo de esta pasada. No se cambiaron producción, CI/CD, pagos ni schema.

## Evidencia comprobada

| Capa | Comprobación | Resultado |
|---|---|---|
| Git | `git ls-remote origin refs/heads/main` | `1863d36c8ebe359abc6feedbafdfe06809133968` |
| Checkout | `git branch --show-current`, `git log -1` | `feat/consolidate-contractor-agents-misc`, misma base; worktree con WIP |
| Móvil | `gh pr view 598 --repo Semse-projet/project-manager-app --json number,state,mergedAt,mergeCommit` | MERGED, `a42600ec10cbcfb93bd186d1552357b941196c99`, 2026-09-08T03:45:26Z |
| Actions | `gh run view 34296804079 --repo Semse-projet/project-manager-app --json status,conclusion,jobs,url` | `completed`, `startup_failure`, `jobs: []`; no demuestra ejecución de tests ni causa de facturación |
| Salud API | `GET https://api.semseproject.com/v1/health` | `data.status=ok`, `persistence=prisma`, 2026-09-09T02:08:30Z; sin SHA verificable en respuesta |
| Railway | `railway status --json` | Unauthorized; falta sesión autorizada para inspeccionar deployments/configuración |
| SDD | `pnpm spec:validate:strict` al inicio | 123 specs, cero errores y warnings |
| Preflight nuevo | `node tests/unit/mission-control-preflight.test.mjs` | 6/6; transporte, sesión/tenant/rol, fuentes degradadas, redacción y falta de credenciales |

Run de Actions:
[34296804079](https://github.com/Semse-projet/project-manager-app/actions/runs/34296804079).
Merge móvil: [PR #598](https://github.com/Semse-projet/project-manager-app/pull/598).
Los timestamps UTC del 9 de septiembre corresponden al día 8 en New York.

## Hallazgo que cambia el siguiente paso

`apps/api/src/modules/ops/mission-control/mission-control.policy.ts`, función
`isMissionControlV2Enabled`, usa **flag global OR pertenencia exacta a allowlist**.
La lectura antigua del spec F4 confundía flag global ausente con canary apagado.

Con `SEMSE_MISSION_CONTROL_V2_ENABLED=false` (o ausente) y
`SEMSE_MISSION_CONTROL_V2_CANARY_TENANT_IDS=tenant_default`, ese tenant puede
acceder a F4. `ENABLED=true` habilita todos los tenants y no es necesario para
el canary. Se corrige la documentación y se añaden aserciones para flag ausente.

La configuración de agosto no prueba cuál es la configuración actual. El gate
F4 sigue abierto por falta de evidencia funcional autenticada de producción,
no por la ausencia histórica del flag global.

## Orden de cierre completo

| Tramo | Trabajo restante | Evidencia necesaria para cerrar |
|---|---|---|
| F0 | Mantener verdad documental | Estado actual por capa; sin copiar SHA histórico como presente |
| F1-F | Canary transversal del Event Backbone | Atomicidad, recuperación Redis, SLO, duplicados cero, DLQ/replay auditado |
| F2 | Resolver verificación/compensación explícita y alcance de video | Contrato acordado, adapters y tests; no inferir cierre global desde gobernanza implementada |
| F3 | Mantener alcance canary y completar observación/promoción si corresponde | Replay/mismatch/SLO con tenant, fecha y SHA; sin extrapolar a todos los tenants |
| F4 — siguiente gate secuencial | Preflight autenticado, señal/incidente sintéticos, duplicate keys, dry-run de adapters, SSE/audit/métricas | Resultado reproducible en producción, aislamiento de target y rollback; después actualizar a VERIFIED/CANARY |
| F5 | Tras cierre F4: child spec/plan/tasks/analyze/checklist y ledger | Débitos=créditos, moneda, reversals inmutables, replay y reconciliación |
| F6 | Tras F5: child de agenda/dispatch | Conflictos, zonas horarias, recordatorios idempotentes y sincronización |
| F7 | Tras F6: child multimodal sobre contratos existentes | Lineage, límites, retención, revisión humana y video temporal |
| F8 | Tras F7: children por vertical | Leases, budgets, retries acotados, kill switch, dry-run y review |
| F9 | Tras F8: cierre operacional | Restore real DB/storage, RPO/RTO, canaries, rollback y SLO |
| F10 / identidad y originador | Cerrar journeys/activación; recompensa según gate legal por país | Pruebas por capacidad y permisos; decisión ADR-025 antes de tools externas |
| Móvil / LiveSession | Canary en dispositivos, build iOS y backend LiveSession posterior a contratos Fase A | Ownership, migración, SSE, build/device y release separados |

Las dependencias F4→F5→F6→F7→F8→F9 vienen de
`docs/specs/platform/production-convergence-program.tasks.md`; los programas
transversales conservan sus contratos propios. Esta tabla no aprueba decisiones
de producto, pagos, proveedores ni cambios de producción pendientes.

## Entrega preparada para F4

- `scripts/mission-control-preflight.mjs`: GET health/auth/me/runbooks/exceptions,
  con credenciales de una sesión existente `OPS_ADMIN` de `tenant_default`.
- HTTPS salvo loopback; sin redirects; timeout; sin cuerpos/tokens en salida.
- Falta de configuración → exit 2; fallo → exit 1; lectura satisfactoria → exit 0.
- Siempre `canaryVerified: false`: una lectura no certifica efectos, SSE ni SLO.
- Runbook `docs/runbooks/MISSION_CONTROL_2.md` contiene ejecución, prueba de
  efectos sintéticos y rollback (vaciar allowlist, mantener flag global false).

Para continuar se necesita acceso autenticado al entorno: sesión Railway y
sesión OPS_ADMIN de `tenant_default` mediante `SEMSE_OPS_ACCESS_TOKEN` local.
No guardar tokens en Git ni pegarlos en la conversación. Primero ejecutar el
preflight; sólo modificar configuración si la evidencia demuestra que hace falta.
AGENTS.md restringe cambios de producción, por lo que ese cambio específico
requeriría autorización explícita. El fallo de Actions requiere inspección de
Settings/Actions por alguien con acceso si la consulta de logs sigue sin jobs.

## Verificación de cierre de esta pasada

La sesión se retomó después del apagado del equipo, conservando la rama y los
cambios locales. Se completaron de nuevo las comprobaciones que ya podían
ejecutarse sin acceso a producción:

| Comprobación | Resultado al retomar |
|---|---|
| `pnpm spec:validate:strict` | 123 specs, cero errores y warnings |
| `git diff --check` | Sin errores |
| `node tests/unit/mission-control-preflight.test.mjs` | 6/6 |
| `node --experimental-strip-types tests/unit/mission-control-2-web.test.ts` | 3/3 |
| `node --experimental-strip-types tests/unit/web-bff-auth-policy.test.ts` | 4/4 |
| `git ls-remote origin refs/heads/main` | Sigue en `1863d36c8ebe359abc6feedbafdfe06809133968` |
| `gh pr view 486 --repo Semse-projet/project-manager-app --json state,mergedAt,mergeCommit,url` | MERGED, `afb2dccd14d82eb4abae7f3c89ea9869ca62537b`, 2026-07-31T12:09:08Z; T-054 reconciliada |
| `gh run view 34296804079 --repo Semse-projet/project-manager-app --json status,conclusion,jobs,url` | Sigue `completed/startup_failure`, sin jobs |
| `railway status --json` | Sigue Unauthorized |
| Preflight con `SEMSE_API_URL=https://api.semseproject.com` | Exit 2, `MISSING_OPS_ACCESS_TOKEN`; sin solicitudes de red |

Compilación y regresiones del backend: en ejecución tras la recuperación;
registrar el resultado terminal antes de considerar cerrada la validación local.

El gate de producción F4 y la secuencia F5–F9 siguen abiertos. El siguiente paso
dependiente del operador es restaurar la sesión Railway y proporcionar una
sesión existente OPS_ADMIN de `tenant_default` al entorno local del preflight.
No se certifica el estado actual del despliegue desde evidencia histórica.
