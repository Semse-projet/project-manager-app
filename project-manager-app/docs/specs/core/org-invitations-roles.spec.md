---
id: "core.org-invitations-roles"
title: "Invitaciones con puesto y responsabilidades, e invitar a un dueño (piloto, T-08)"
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
migration_status: "PENDING"
feature_flags:
  - "SEMSE_ORG_INVITATIONS_ENABLED"
production_evidence: []
related_files:
  - "apps/api/src/modules/organizations/invitations.service.ts"
  - "apps/api/src/modules/organizations/invitations.controller.ts"
  - "apps/web/app/(app)/client/team/page.tsx"
  - "apps/web/app/api/semse/organizations/[orgId]/invitations/route.ts"
  - "apps/web/app/semse-api.ts"
  - "packages/db/prisma/schema.prisma"
  - "packages/db/prisma/migrations/20261211040000_org_invitation_job_title/migration.sql"
  - "packages/auth/src/rbac.ts"
  - "docs/specs/core/org-invitations.spec.md"
related_tests:
  - "apps/api/test/org-invitations-roles.test.ts"
  - "apps/api/test/org-invitations-roles-integration.test.ts"
  - "apps/api/test/org-invitations.test.ts"
  - "apps/api/test/pilot-fieldops-authz-integration.test.ts"
related_endpoints:
  - "POST /v1/organizations/:orgId/invitations"
  - "POST /v1/organizations/:orgId/invitations/accept"
related_events: []
related_agents: []
last_verified: "2026-12-11"
---

# Spec: Invitaciones con puesto y responsabilidades, e invitar a un dueño

> **APROBADO por el propietario el 11-12-2026 03:54 UTC** con las recomendaciones
> R-01 (solo otro CLIENT de la empresa invita a un dueño), R-02 (72 h, solo por correo)
> y R-03 (sin permisos a medida: el puesto es descriptivo). Aprobar el spec no autoriza
> aplicar la migración, fusionar, desplegar ni encender flags. Amplía `core.org-invitations` (APPROVED v0.2), cuya regla AC-02 («solo es
> invitable WORKER») cambiaría con este spec. T-11 (revisión externa del dueño
> mientras no tiene cuenta) queda fuera: va en un documento de diseño aparte.

Base inspeccionada: `main` = `93ca995921de8d8650a6a5eadd30b37a9b4d1cf2`.

## 1. Problema y resultado

Hoy solo se puede invitar con el rol WORKER (`INVITABLE_ROLES = ["WORKER"]`,
`invitations.service.ts:24`) y la invitación solo lleva correo, rol y caducidad. Para
el piloto hace falta:

1. Dar de alta al dueño de la empresa con su propia identidad (etapa 2 de la
   incorporación, D-Y3), para que la aprobación final de horas y la descarga de la
   auditoría sean suyas y no del encargado.
2. Que cada persona invitada lleve su puesto y sus responsabilidades, para que el
   parte diario y la auditoría digan quién es quién en la obra.

Resultado esperado: un dueño (CLIENT) de la organización puede invitar a otro dueño
o a un trabajador, indicando puesto y responsabilidades. La persona acepta con su
propia cuenta. Los permisos siguen saliendo del rol.

## 2. Alcance

### Incluido

1. Roles invitables: `WORKER` y `CLIENT`.
2. Campos opcionales `jobTitle` (máx. 80) y `responsibilities` (máx. 500) en la
   invitación y en la membresía que crea al aceptarse.
3. Regla de escalada: solo un CLIENT con Membership ACTIVE en esa org puede invitar
   a un CLIENT. PRO y quien solo tenga `org:members:invite` por otro rol pueden
   invitar WORKER, como hoy.
4. Invitación de CLIENT con caducidad máxima de 72 h y solo con entrega por correo
   (el enlace no se muestra al invitador).
5. La pantalla «Equipo e invitaciones» muestra rol, puesto, responsabilidades y un
   resumen fijo de lo que permite cada rol.
6. Migración aditiva: columnas anulables en `OrgInvitation` y `Membership`.

### Fuera de alcance

- Permisos a medida por persona (los permisos siguen siendo los del rol).
- Invitar `PRO` u `OPS_ADMIN`.
- Cambiar el puesto o el rol de una membresía ya activa (sería otra pantalla).
- T-11 y cualquier firma o aprobación digital atribuida a una persona sin cuenta.

## 3. Actores, permisos y límites

| Actor | Puede | No puede |
|---|---|---|
| CLIENT con Membership ACTIVE en la org | Invitar WORKER o CLIENT con puesto y responsabilidades | Invitar en otra org; invitar PRO/OPS_ADMIN |
| PRO con `org:members:invite` en la org | Invitar WORKER, como hoy | Invitar CLIENT |
| WORKER | Nada nuevo | Invitar |
| Invitado | Aceptar con su propia cuenta y correo coincidente (AC-04 vigente) | Aceptar en nombre de otro |

- La autoridad sale de la membresía en la org de la invitación (ADR-040).
- `jobTitle` y `responsibilities` son datos personales laborales: no van a logs ni a
  telemetría; sí a la auditoría del alta.
- Todo lo demás de `core.org-invitations` (token, fragmento, límites, flags) no cambia.

## 4. Escenarios y criterios de aceptación

- **AC-01.** CLIENT de A invita CLIENT con puesto «Dueño» → 201; al aceptar, la
  Membership nueva es CLIENT, ACTIVE, con ese puesto.
- **AC-02.** PRO o WORKER que intenta invitar CLIENT → 403 sin efectos.
- **AC-03.** Rol fuera de `WORKER`/`CLIENT` → 422 sin efectos (sustituye AC-02 del
  spec padre).
- **AC-04.** Invitación CLIENT: la respuesta nunca trae el token, aunque la entrega
  por correo esté apagada; si el correo está apagado → 409 «requiere correo».
- **AC-05.** Invitación CLIENT con caducidad > 72 h → se recorta a 72 h.
- **AC-06.** `jobTitle` > 80 o `responsibilities` > 500 caracteres → 400. Se recortan
  espacios y se rechazan caracteres de control.
- **AC-07.** El correo de invitación muestra el rol en palabras y el puesto, escapados
  (mismo `escapeHtml` de #1262).
- **AC-08.** La auditoría `membership.created` incluye rol y puesto.
- **AC-09.** Invitaciones antiguas sin puesto siguen funcionando igual.
- **AC-10.** Con la política de T-02, estas rutas ya tienen la capacidad
  `org.membership`; no se añade capacidad nueva.

## 5. Contratos

### API — `POST /v1/organizations/:orgId/invitations`

Cuerpo: `{ email, role: "WORKER" | "CLIENT", jobTitle?, responsibilities?, expiresInDays? }`.
Errores nuevos: 403 (escalada), 409 (CLIENT sin entrega por correo).

### UI

En «Equipo e invitaciones»: selector de rol (Trabajador / Dueño o administrador),
campos de puesto y responsabilidades, y una frase fija por rol con lo que permite.
La UI no es control; la API decide.

### Agente/Prometeo

Ningún agente puede crear invitaciones.

## 6. FSM, eventos y reconstrucción

Sin estados nuevos. Reutiliza `membership.created`; no se crean eventos nuevos.

## 7. Datos y migración

Migración aditiva y anulable:

- `OrgInvitation.jobTitle String?`, `OrgInvitation.responsibilities String?`
- `Membership.jobTitle String?`, `Membership.responsibilities String?`

Sin backfill. Se aplica con `prisma migrate deploy` dentro del despliegue normal
(OK aparte del propietario, como toda migración).

## 8. Observabilidad, despliegue y activación

Sin flag nuevo: depende de `SEMSE_ORG_INVITATIONS_ENABLED`. Reversión: el código
viejo ignora las columnas nuevas.

## 9. Tests requeridos

Unitarias de validación y escalada; integración con Postgres real para AC-01, AC-02,
AC-04, AC-08; regresión de `org-invitations.test.ts` y `register-invited.test.ts`.

## 10. Mapa de implementación

### API

`invitations.service.ts` (roles, escalada, 72 h, correo obligatorio), esquema zod en
`packages/schemas`, plantilla del correo.

### Web

`apps/web/app/(app)/client/team/page.tsx` y la función cliente de invitaciones.

### Worker/Packages/DB

`packages/db/prisma/schema.prisma` + migración nueva; `packages/schemas`.

### Tests

`apps/api/test/org-invitations-roles.test.ts`,
`apps/api/test/org-invitations-roles-integration.test.ts`.

## 11. Investigación externa

No aplica.

## 12. Gates de cierre

1. Spec aprobado por el propietario, con las decisiones de la sección 13.
2. PR en borrador con CI verde. Migración, fusión y despliegue con OK aparte.

## 13. Decisiones del propietario (resueltas 11-12-2026 03:54 UTC)

| ID | Pregunta | Decisión |
|---|---|---|
| R-01 | ¿Quién puede invitar a un dueño (CLIENT)? | Solo otro CLIENT de esa empresa. |
| R-02 | ¿Caducidad de una invitación de dueño? | 72 horas, solo por correo. |
| R-03 | ¿Permisos a medida por persona? | No: los permisos salen del rol; el puesto es descriptivo. |

## 14. Notas de implementación

- Se apila sobre #1262 (resto de #1018: `escapeHtml`, token en `#token=`, auditoría en la
  transacción), que AC-07 necesita.
- `canInviteRole` e `invitationExpiry` son funciones puras exportadas; el reenvío de una
  invitación CLIENT también exige ser CLIENT, mantiene 72 h y exige correo.
- AC-06: la validación vive en `createInvitationSchema` (controlador), que rechaza
  caracteres de control (salto de línea permitido solo en responsabilidades).
- La prueba de `core.org-invitations` AC-02 («solo WORKER») se actualizó: PRO/OPS_ADMIN
  siguen siendo 422 y un PRO que invita CLIENT recibe 403.
