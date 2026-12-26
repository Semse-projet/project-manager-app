# 2026-12-05 — G2 (#1152): pruebas negativas del piloto Field Operations contra PostgreSQL real

## Contexto
El control G2 (Seguridad) del piloto Field Operations (#1152) fue aprobado por el propietario el 2026-12-05 (P1–P4). P2 pide pruebas negativas contra PostgreSQL real para las áreas del recorrido que solo tenían fixtures en memoria. DEC-PLATFORM-001 nivel 2, control (e), exige ese tipo de prueba enlazada por SHA.

## Cambio
Un único archivo de pruebas, sin código de producción:
`apps/api/test/pilot-fieldops-authz-integration.test.ts` (lo ejecuta `pnpm --filter @semse/api test:integration`, workflow *API Integration*).

| Caso | Qué comprueba |
|---|---|
| G2-INV | Invitar: 404 sin membresía o con membresía SUSPENDED, 403 WORKER, 404 desde otra tenant u otra org, 422 rol no invitable; aceptar con otro correo no consume el token; flag apagada = 404. |
| G2-CREW | Gestionar cuadrillas: 404/403 según membresía y permiso; cuadrilla o trabajador de otra tenant/org rechazados; la lista de miembros solo para el supervisor vigente; suspender la membresía oculta la cuadrilla. |
| G2-ALLOC | Asignar tareas: 403 miembro no supervisor, 404 sin membresía u otra tenant, 422 trabajador fuera de la cuadrilla u otra tenant; supervisor suspendido pierde la autoridad. |
| G2-CORR | Correcciones de horas: solo el propio registro; revisar exige org:labor:manage vigente en esa org/tenant; autoaprobación 403; aprobar aplica el cambio una sola vez (409 en doble revisión). |
| G2-REPORT | Parte diario (D4): genera el supervisor; revisa y publica un gestor vigente distinto; autoaprobación 403; publicar sin revisar 409; parte revisado no se regenera; flag apagada = 404. |

Los roles de sesión se pasan "inflados" (p. ej. OPS_ADMIN) en los casos negativos: la autorización debe salir de la membresía vigente en la base, nunca de la sesión.

## Verificación
- Local: PostgreSQL 16 desechable en 127.0.0.1:5433 (`semse_test_g2`), migraciones con `scripts/pre-migrate.mjs`, `SEMSE_ALLOW_DISPOSABLE_PILOT_AUTHZ_DB=1`: 5/5.
- Prueba de mutación: al quitar del build la regla de autoaprobación del parte diario, o el filtro `status: "ACTIVE"` de la membresía en cuadrillas, el caso correspondiente falla.

## Límites
- No cubre evidencia ni Time Tracker (ya tienen pruebas contra PostgreSQL real) ni la capa HTTP/BFF (401 sin sesión), que corresponde a G4.
- No autoriza merge, despliegue ni flags. Puerta global del Plan 13 cerrada.
