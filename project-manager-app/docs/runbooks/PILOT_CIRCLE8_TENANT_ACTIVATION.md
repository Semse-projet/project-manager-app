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
5. 🔒 Prometeo permanece **apagado para Circle 8** hasta que se implemente y
   verifique un bloqueo del servidor independiente de la lista de capacidades.
   El bloqueo debe seguir a la organización antes, durante y después del cambio
   de tenant, incluso con una configuración incompleta. Si no puede garantizarse,
   **no ejecutar este runbook**. El bloqueo no debe desactivar el registro de
   horas ni la revisión del dueño.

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

Herramienta (PROM-C8-ACT-001): `packages/db/scripts/pilot-tenant-move.ts` en modo
dry-run, que corre en una transacción `READ ONLY` y puede ejecutarse antes de
crear el tenant de destino:

```bash
cd packages/db
npx tsx scripts/pilot-tenant-move.ts --org <orgId de Circle 8> --to tenant_pilot_circle8 --report inventario.json
```

El informe da `orgsInSourceTenant` (punto 2), miembros con otras membresías
(punto 3, solo conteos), filas por tabla a mover y en conflicto (punto 4), el
AuditLog que se preserva y las filas de usuario que no se mueven.
`members.primaryElsewhere` cuenta los miembros cuya membresía ACTIVE más antigua
(la que usa el login) no es Circle 8: tras el traslado entrarían fuera del piloto.
`linkedNotMoved` cuenta filas sin columna de org pero ligadas a la org por una
relación directa (p. ej. `Evidence` → `Project` de la org); si hay alguna, el
modo real aborta. `notAttributable` queda solo para tablas sin ningún enlace
reconocible (enlaces de dos saltos, como `WorklogEntry` → `FieldUnit` → `Project`,
no se cuentan). No incluye
nombres, correos ni ids de personas. 🔒 Ejecutarlo contra producción, aunque
sea solo lectura, requiere el OK del propietario.

## Paso 2 — 🔒 Crear el tenant del piloto

Una fila `Tenant` normal (por ejemplo `id = tenant_pilot_circle8`, nombre visible
«Piloto Circle 8», `status = active`). La migración aditiva de AC-14 crea
un campo de enrolamiento en la organización, apagado por defecto; no mueve
ni enrola datos por sí sola. Con un OK separado, registrar la organización en
ese campo antes de exponer el piloto o mover su tenant. Mantener
`SEMSE_PROMETEO_LOCAL_CHAT_ENABLED_ORG_ID` sin valor. El enrolamiento persiste
durante la reversión; no se quita para apagar el chat.

## Paso 3 — 🔒 Mover la organización y sus datos

1. `packages/db/scripts/pilot-tenant-move.ts`: dry-run por defecto; el modo real
   (`--apply --expect <informe del dry-run>`) exige el tenant de destino creado,
   cero filas en conflicto (filas de la org que también apuntan a otra org), cero
   filas en `linkedNotMoved` y
   los mismos conteos que el dry-run. Probado con datos sintéticos en
   `apps/api/test/pilot-tenant-move-integration.test.ts`.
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

Reversión del paso 3: el mismo script con `--to <tenant de origen>`, tras su
propio dry-run. Las filas de usuario sin organización (memoria de Prometeo por
usuario, notificaciones, etc.) no se mueven: el informe las lista para decidir.

## Paso 4 — Validar en un laboratorio desechable

No abrir chat con cuentas de Circle 8 ni introducir datos reales. Con un Worker
ficticio de una organización de prueba, verificar:

| Condición | Resultado exigido |
| --- | --- |
| Chat apagado, lista vacía o configuración incompleta | Chat no disponible; cero llamadas a Ollama o a proveedores externos. |
| Chat encendido, política restrictiva activa y Ollama inaccesible | Error controlado de modelo no disponible; cero llamadas a proveedores externos. |
| Chat encendido, política restrictiva activa y Ollama disponible | Respuesta solo mediante el Ollama en loopback de la API, con nube deshabilitada y sin egreso externo. |
| Chat apagado y luego se retira la restricción | Chat sigue no disponible; cero llamadas a cualquier proveedor. |

Comprobar también que las horas y la revisión del dueño siguen funcionando con
el chat apagado, y que la política no cambia el comportamiento de otra
organización. Registrar commit, entorno y resultados sin guardar mensajes,
credenciales ni datos de usuarios. La prueba autenticada local en Windows
demostró respuesta y error controlado al apagar Ollama; no verifica egreso a
nivel del sistema, reversión ni topología alojada. Un servicio separado en la
red privada de Railway no satisface el requisito de loopback de la API.

## Paso 5 — 🔒 Aplicar la restricción con chat apagado

1. Confirmar que el bloqueo de chat de la organización está efectivo y no
   depende de la lista. No usar el chat real como verificación.
2. Valor: solo el id del tenant del piloto en
   `SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS`, en el servicio API y en el worker.
3. Despliegue por el workflow Railway Deploy (sin redeploy manual), con Health Gate.
4. Verificar por separado el recorrido G0 de horas y revisión; la denegación de
   capacidades excluidas (AC-13) solo con el ensayo y las cuentas autorizadas.
   Chat sigue apagado. Encenderlo requiere su propia autorización y evidencia
   de la frontera local en el entorno previsto, no solo del laboratorio Windows.

**Reversión:** apagar primero el chat de la organización y comprobar el
bloqueo efectivo; solo entonces cambiar la lista o revertir el despliegue. No
revertir a un artefacto que pierda el bloqueo mientras exista acceso al chat
del piloto. Si no se puede preservar el bloqueo, detener la reversión prevista
y escalar; nunca vaciar la lista como primera acción.

## Fuera de este plan

Encender los flags del piloto, enviar correos al dueño, la puerta G6 y el revisor
externo: cada uno sigue su propio proceso y OK.
