# Prometeo y revisión del dueño dentro del piloto Circle 8 (PR borrador)

Fecha: 2026-12-12. Base: `main` 4e22cab9cbdcffdb8abd3301019dc4f0022ab392.
Pedido: Yoni, 12-12-2026 15:52 UTC. Alcance: PR borrador, sin fusionar ni tocar Railway.

## Qué se verificó

- T-02 (#1263) está en `main`: lista `PILOT_CAPABILITIES`, deny-by-default.
- Las rutas de owner-review (#1267/#1276/#1277 ya fusionados) y de Prometeo no tenían
  `@TenantCapability`: con el tenant restringido darían 403.
- El chat real de Prometeo es `POST /v1/ai-models/prometeo/chat` (web y móvil), no
  `v1/prometeo`. El hallazgo inicial no lo incluía.
- `v1/prometeo/missions` no tiene llamadas desde la web; `v1/prometeo` tiene ~30 rutas,
  de las que el chat solo usa las de herramientas.
- El registro de herramientas ejecuta en proceso visión, pagos, agro y el tracker legacy;
  abrir la ruta sin filtro por herramienta saltaría la política.

## Qué cambia (solo con el tenant restringido; variable vacía = sin cambios)

- Capacidades nuevas: `fieldops.owner-review`, `prometeo.chat`, `prometeo.tools`.
- `PILOT_PROMETEO_TOOLS` + `assertPilotPrometeoTool` al invocar y aprobar herramientas.
- Spec: enmienda E-P (sección 13) en REVIEW. Plan de activación:
  `docs/runbooks/PILOT_CIRCLE8_TENANT_ACTIVATION.md`.

## Pruebas locales

- `tenant-capability.test.ts`, `tenant-capability-phase-b.test.ts`: 18/18.
- `tenant-capability-integration.test.ts` con Postgres local: 2/2.
- Tests de herramientas, copiloto y owner-review: 103/103.
- Suite unitaria de la API: 4356 pasan, 8 fallan en `satellite-webhooks-service.test.ts`
  (validación SSRF sin red en el sandbox); fallan igual en `main` sin estos cambios.
- `spec:validate --strict`: 0 errores.

## Pendiente (no hecho a propósito)

Aprobar la enmienda; fusionar; desplegar; AC-14/15/16 antes de activar; crear tenant,
mover la org y poner la variable (cada uno con OK aparte).
