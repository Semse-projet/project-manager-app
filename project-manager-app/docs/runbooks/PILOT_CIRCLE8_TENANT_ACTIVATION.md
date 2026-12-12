# Plan de activación del tenant restringido del piloto Circle 8

Estado: **PLAN, sin ejecutar.** Nada de este documento se ha hecho en producción.
Cada paso marcado con 🔒 necesita un OK aparte del propietario (puerta global del
Plan 13). Base inspeccionada: `main` = `4e22cab9cbdcffdb8abd3301019dc4f0022ab392`.

Spec: `docs/specs/platform/tenant-capability-policy.spec.md` (1.0 APPROVED + enmienda
E-P en revisión, sección 13). Rollout general del piloto:
`docs/runbooks/PILOT_FIELDOPS_ROLLOUT.md`.

## Por qué hay que mover la organización

- Las cuentas nuevas se crean en el tenant compartido
  (`SEMSE_DEFAULT_TENANT_ID`, por defecto `tenant_default`;
  `apps/api/src/modules/auth/auth.service.ts`, `register`). Si Circle 8 está ahí,
  restringir ese tenant restringiría a todos los usuarios de SEMSE.
- Por eso el piloto necesita su propio tenant y la organización de Circle 8 debe
  pasar a él.
- Mover la organización no es cambiar una columna: unos 150 modelos del esquema
  llevan su propio `tenantId` (cuadrillas, obras, horas, partes diarios,
  invitaciones, ciclos de revisión del dueño, memoria de Prometeo, etc.). Si solo
  cambia `Org.tenantId`, `resource-scope.ts` devolvería 404 sobre los datos
  existentes de la empresa.
- El tenant de la sesión sale de la membresía principal al iniciar sesión
  (`primaryMembership.org.tenantId`) y la sesión guardada lo fija. Las sesiones
  abiertas antes del cambio seguirían en el tenant viejo.

## Precondiciones

1. 🔒 Enmienda E-P aprobada y PR de capacidades fusionado y desplegado por el gate
   (CI de `main` → Railway Deploy «SHA verificado por CI» → Health Gate, en los 4
   servicios). Con la variable vacía no cambia nada (AC-12).
2. 🔒 Decisión sobre AC-14 (qué proveedores de IA reciben datos del piloto) y su
   código; AC-15 (sin escrow/disputas/evidencias en el contexto) y AC-16 (aviso de
   memoria en JUR-PILOT-01).
3. Puerta G6 en GO. Este plan no cambia G6 ni sus requisitos.
4. Copia de seguridad reciente de la base de producción y ventana acordada con
   Yoni (la cuadrilla deberá volver a iniciar sesión).

## Paso 1 — Inventario, solo lectura

Con consultas de solo lectura, sin copiar datos personales al informe:

1. Id de la organización de Circle 8 y su `tenantId` actual.
2. Otras organizaciones del mismo tenant. Si Circle 8 ya está sola en un tenant
   propio, se salta el paso 3 y se restringe ese tenant.
3. Miembros de la organización y sus otras membresías (Yoni tiene cuentas de
   Worker, Admin y Cliente; con T-07 aplazado, la sesión usa la membresía
   principal). Anotar para cada usuario cuál es su membresía principal.
4. Lista de tablas con filas de la organización: toda tabla con `tenantId` y
   `orgId` (o relación a una fila de la org) y su conteo. El resultado es la lista
   cerrada que mueve el paso 3.
5. Filas sin `orgId` del tenant que sí sean de la empresa (por ejemplo, registros
   de auditoría heredados con `orgId` nulo) se dejan donde están.

Salida: informe con conteos por tabla, revisado por Yoni antes de seguir.

## Paso 2 — 🔒 Crear el tenant del piloto

Una fila `Tenant` normal (por ejemplo `id = tenant_pilot_circle8`, nombre visible
«Piloto Circle 8», `status = active`). Sin migración de esquema.

## Paso 3 — 🔒 Mover la organización y sus datos

1. Script de un solo uso, versionado en un PR propio, con modo `--dry-run` por
   defecto que imprime los conteos del paso 1.4 y no escribe.
2. En modo real, una sola transacción: `Org.tenantId` y el `tenantId` de cada fila
   de la lista cerrada pasan al tenant nuevo. Si algún conteo difiere del dry-run,
   se aborta.
3. `AuditLog` histórico: no se reescribe (regla de preservar históricos). Los
   registros anteriores quedan en el tenant viejo y siguen visibles para quien ya
   podía verlos; la auditoría nueva nace en el tenant del piloto. Si Yoni prefiere
   moverlos, se decide antes y se anota.
4. Revocar las sesiones abiertas de los miembros de Circle 8 para que el próximo
   inicio de sesión tome el tenant nuevo.
5. Prueba en una copia sintética de la base antes de producción (lab local L-1 o
   base desechable), con el mismo script.

Reversión del paso 3: el mismo script en sentido inverso con la lista guardada del
dry-run.

## Paso 4 — Verificación con la variable aún vacía

Con `SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS` vacía, el recorrido G0 completo de
Circle 8 (invitar → cuadrilla → tarea → horas → nota → parte → revisión del dueño)
y el chat de Prometeo funcionan igual que antes. Cero 404 nuevos en logs.

## Paso 5 — 🔒 Poner el id en la variable

1. Valor: solo el id del tenant del piloto en
   `SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS`, en el servicio API y en el worker.
2. Despliegue por el workflow Railway Deploy (sin redeploy manual), con Health Gate.
3. Verificar:
   - recorrido G0 y chat de Prometeo en el tenant del piloto, sin 403;
   - una ruta fuera de la lista (por ejemplo visión o misiones) → 403 y una fila
     `platform.capability.denied`;
   - una herramienta fuera de `PILOT_PROMETEO_TOOLS` → 403 (AC-13);
   - un usuario de otro tenant no ve cambios.

Reversión: vaciar la variable y redesplegar por el workflow. No hay datos que
deshacer.

## Fuera de este plan

Encender los flags del piloto, enviar correos al dueño, la puerta G6 y el revisor
externo: cada uno sigue su propio proceso y OK.
