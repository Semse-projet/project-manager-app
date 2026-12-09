# Runbook — Activación y rollback del piloto Field Operations (#1152)

> G5 P4, aprobado por el propietario el 6-12-2026 12:20 UTC. Este documento **no
> autoriza** activar nada: cada paso de activación exige el OK explícito del
> propietario y, desde el paso 4, el revisor externo de nivel 3 (G2 P1/P4).
> La puerta global del Plan 13 sigue cerrada hasta G6.

## 1. Flags del piloto (servicio `semse-API`, entorno `production`)

| Orden | Variable | Qué abre | Apagado (`!= "true"`) |
|---|---|---|---|
| 1 | `SEMSE_CREWS_ENABLED` | cuadrillas, `/v1/crews/*` | 404 en las rutas; datos intactos |
| 2 | `SEMSE_TASK_ALLOCATION_ENABLED` | tareas y asignaciones de cuadrilla | 404; datos intactos |
| 3 | `SEMSE_ORG_INVITATIONS_ENABLED` | invitar a la organización | 404; invitaciones pendientes no se pueden aceptar |
| 3b | `SEMSE_INVITED_REGISTRATION_ENABLED` | registro de cuenta nueva desde invitación (exige `SEMSE_INVITATION_EMAIL_DELIVERY` encendido) | registro invitado cerrado |
| 4 | `SEMSE_DAILY_REPORTS_ENABLED` | parte diario (generar, revisar, publicar) | 404; partes existentes intactos |
| 5 | `SEMSE_LABOR_POLICY_ENABLED` | política laboral | no existe en producción (6-12) |
| 6 | `SEMSE_WORKSITE_BINDING_ENABLED` | ubicación y vinculación de obra | no existe en producción (6-12) |
| 7 | `SEMSE_GEOFENCE_POLICY_ENABLED` | geocerca / inicio automático | no existe en producción (6-12) |

`SEMSE_INVITATION_EMAIL_DELIVERY` no es un flag de activación: controla si el token
de invitación se envía por correo o se devuelve al que invita (BO-01).

Los pasos 6 y 7 tratan **ubicación como dato personal** (G0): antes de activarlos,
revisión de privacidad registrada y consentimiento visible en la app.

Estado al 6-12-2026: los logs HTTP mostraban `GET /v1/crews/mine` → 200 entre 12-nov y
5-dic, es decir `SEMSE_CREWS_ENABLED=true` antes de G6. G5 P0 decidió apagar hasta G6.

## 2. Activación (cuando G6 abra la puerta)

1. Confirmar que `main` desplegado tiene CI verde y Health Gate verde
   (`railway-deploy.yml`), y anotar SHA, run de CI y deployment de Railway.
2. Ventana acordada con la empresa piloto; una persona de guardia.
3. Cambiar **un** flag a `true` en la pestaña Variables de `semse-API` y pulsar Deploy
   una vez (reinicia la API con el mismo SHA; no hay build nuevo).
4. Correr el smoke autenticado de solo lectura (`platform.pilot-fieldops-smoke`) y
   revisar logs 10 min (sección 4).
5. Registrar: flag, valor anterior, hora UTC, SHA, quién aprobó.
6. Repetir por orden. No encender dos flags en el mismo despliegue.

## 3. Rollback

**Rollback de activación (primero siempre):** poner el flag en `false` y Deploy. Las
rutas responden 404 en cuanto la API reinicia; no se borra ningún dato. Verificar en
logs HTTP que la ruta afectada responde 404.

**Rollback de código:** re-ejecutar `Railway Deploy` NO retrocede código. Hacer
`git revert` del commit en `main` por PR; CI + gate despliegan el revert. No usar
"Redeploy" ni "Rollback" de la interfaz de Railway: sirve un SHA sin pasar por el gate
y lo detecta `production-unvalidated-deploy-alarm.yml`.

**Rollback de datos:** no hay PITR (G3). Último recurso: backup diario del volumen,
que **sobrescribe** producción entera; decisión exclusiva del propietario. Antes,
copia lógica como en el simulacro de G3 P2.

## 4. Qué vigilar

- 5xx en `/v1/crews*`, `/v1/task-allocations*`, `/v1/daily-reports*`,
  `/v1/invitations*`, `/v1/organizations/:orgId/invitations*` (logs HTTP de `semse-API`).
- 404 inesperados en esas rutas con el flag encendido (variable mal escrita).
- 429 en `/v1/auth/login`: límite 5/min por IP cliente; varios trabajadores detrás de
  la misma IP de obra pueden chocar.
- 403/422 en revisión de parte diario: el generador no puede revisarse; RETURN exige nota.

## 5. Quién decide

| Acción | Decide | Registro |
|---|---|---|
| Encender cualquier flag | Propietario + revisor externo (nivel 3) | Doc G5/G6 en Drive + este runbook |
| Apagar un flag | Guardia, sin esperar (seguro) | Avisar al propietario en el día |
| Revert de código | Propietario | PR de revert |
| Restaurar backup | Solo propietario | Incidente |
