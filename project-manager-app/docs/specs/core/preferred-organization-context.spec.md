---
id: "core.preferred-organization-context"
title: "Organización preferida y cambio de organización desde el menú (piloto, T-07)"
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
migration_status: "PENDING"
feature_flags: []
production_evidence: []
related_files:
  - "apps/api/src/modules/auth/auth.service.ts"
  - "apps/api/src/modules/auth/auth.controller.ts"
  - "apps/api/src/modules/auth/auth.repository.ts"
  - "packages/db/prisma/schema.prisma"
related_tests: []
related_endpoints: []
related_events: []
related_agents: []
last_verified: "2026-12-12"
---

# Spec: Organización preferida y cambio de organización desde el menú

> **BORRADOR.** El propietario eligió esta dirección el 12-12-2026 05:12 UTC
> («Org preferida + cambio en menú»). El código espera la aprobación de este spec.
> Aprobarlo no autoriza fusionar, desplegar ni aplicar la migración en producción.

## 1. Problema y resultado

Hoy, una persona con membresías ACTIVE en varias organizaciones entra siempre en la
**más antigua**: `loginWithPassword` toma `user.memberships[0]` y la sesión queda con la
org y los roles de esa membresía (`auth.service.ts`). No puede elegir otra org ni cambiar
sin salir, y no hay manera de llegar a la segunda org desde la web.

Resultado: la persona puede (1) marcar una **organización preferida**, que el login usa
en lugar de la más antigua, y (2) **cambiar de organización** desde el menú, lo que emite
una sesión nueva con la org y los roles de esa membresía.

## 2. Regla que no cambia (ADR-040)

La org de la sesión **nunca autoriza**. Cada servicio sigue sacando la autoridad de la
membresía ACTIVE del actor en la org del recurso. Elegir o cambiar de org solo decide
qué contexto ve la persona (menú, panel, roles que muestra la sesión); no añade permisos
ni cruza tenants. T-02 sigue aplicando: el tenant de la sesión solo resta.

## 3. Alcance

### Incluido

1. `GET /v1/auth/organizations`: lista las membresías ACTIVE del usuario autenticado
   (orgId, nombre de la org, roles en esa org, si es la actual y si es la preferida).
2. `PUT /v1/auth/preferred-organization` con `{ orgId | null }`: guarda o borra la
   preferencia. Solo acepta una org donde el usuario tiene membresía ACTIVE.
3. `POST /v1/auth/switch-organization` con `{ orgId }`: comprueba membresía ACTIVE en esa
   org, emite sesión nueva (`issueSession`) con la org, el tenant de la org y solo los
   roles de esa membresía, y revoca la sesión anterior.
4. Login: si hay preferida y su membresía sigue ACTIVE, se usa; si no, como hoy (la más
   antigua). Una preferida que ya no vale se ignora sin error.
5. Web: selector en el menú de la cuenta, visible solo con 2 o más membresías ACTIVE, y
   casilla «usar siempre esta». BFF en `app/api/semse/auth/...`.
6. Eventos nuevos en `EVENT_CATALOG.md`: `auth.organization.switched` y
   `auth.preferred_organization.updated`.

### Fuera de alcance

- Sesiones con varias orgs a la vez.
- Cambiar los roles de una membresía o aceptar invitaciones desde el selector.
- App móvil (la web adaptable cubre el piloto, Y16).

## 4. Datos

Migración aditiva: `User.preferredOrgId String?` (sin FK obligatoria; nullable). Ningún
dato existente cambia. Si la org se borra o la membresía deja de estar ACTIVE, el login
ignora la preferencia.

## 5. Criterios de aceptación

- **AC-01.** Usuario con membresías en A (más antigua) y B, preferida = B → el login emite
  sesión con orgId B y solo los roles de B.
- **AC-02.** Preferida = B pero la membresía en B está SUSPENDED → el login usa A, sin error.
- **AC-03.** `switch-organization` a B con membresía ACTIVE → 201, sesión nueva con B, la
  sesión anterior queda revocada (su refresh falla) y se audita
  `auth.organization.switched` con org origen y destino.
- **AC-04.** `switch-organization` o `preferred-organization` a una org sin membresía
  ACTIVE, de otro tenant o inexistente → 403 (mismo mensaje en los tres casos).
- **AC-05.** Tras cambiar a B, una acción sobre un recurso de A se decide por la membresía
  en A, igual que antes (ADR-040); nada nuevo se permite por el cambio.
- **AC-06.** Usuario con una sola membresía: el selector no aparece y `GET` lista una org.
- **AC-07.** Límite de frecuencia en `switch-organization` (tier auth).
- **AC-08.** Con T-02, las tres rutas llevan la capacidad `auth.self`.

## 6. Preguntas para el propietario (con recomendación)

- **P-01. Dónde guardar la preferencia.** Recomendado: columna `User.preferredOrgId`
  (migración aditiva pequeña). Alternativa: sin migración, en el navegador (se pierde al
  cambiar de dispositivo).
- **P-02. Al cambiar de org, ¿se cierra la sesión anterior?** Recomendado: sí, una sola
  sesión activa por cambio, para que no queden dos contextos abiertos.
- **P-03. ¿Entra OPS_ADMIN en el selector?** Recomendado: sí, como cualquier membresía,
  y el cambio queda auditado. OPS_ADMIN sigue sin aislamiento por diseño (T-01).

## 7. Tests

Unitarias del servicio (AC-01..AC-04, AC-06) e integración con Postgres efímero
(AC-01..AC-05). Caso en el E2E del piloto si el propietario lo pide.

## 8. Gates

PR en borrador con CI verde. Fusión, migración en producción y despliegue con OK aparte.
