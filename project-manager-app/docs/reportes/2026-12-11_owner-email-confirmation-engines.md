# Reporte · Motores de confirmación del dueño por correo (B1)

Fecha: 2026-12-11 · Rama: `claude/owner-email-confirmation-engines` · Spec: `docs/specs/labor/owner-email-confirmation.spec.md` (DRAFT v0.1)

## Pedido

«Crea el código si no existe u si existe reconciliación en donde sea posible» (encargado, 11-12-2026).

## Qué existía y se concilió

| Pieza | Antes | Ahora |
|---|---|---|
| `labor-summary-timezone.ts` | Semana fija de lunes a domingo; conversión a UTC privada | `weekStartsOn` opcional (lunes por defecto), `weekdayInZone` y `zonedDateTimeToUtc` exportados |
| Invitaciones (BO-01) | Token y HMAC dentro del servicio | Extraído a `common/opaque-token.ts`; mismos hashes |
| `EmailService.send` | Solo `to/subject/html/text` | Adjuntos, `idempotencyKey` de Resend, `allowFallback`, id del mensaje |

## Qué se construyó

Motores puros en `apps/api/src/modules/labor-engine/owner-review/` (ver §4 del spec), detrás de `SEMSE_OWNER_EMAIL_APPROVAL_ENABLED` apagado. Sin rutas, jobs, modelos ni migraciones.

## Pruebas

- `node --experimental-strip-types --test apps/api/test/owner-review-*.test.ts`: **24 de 24 pasan** (Node 22.23.5). Compilado solo de los archivos puros con `tsc` y una declaración temporal de `node:crypto`, porque en este entorno no se instalaron dependencias.
- `node ./scripts/spec-validate.mjs --strict --base-ref origin/main`: 0 errores, 0 avisos.
- `node ./scripts/spec-index.mjs --check`: índice al día.
- **No corrido localmente:** `pnpm build` completo, `test:unit` completo y typecheck de `email.service.ts` e `invitations.service.ts` (necesitan `pnpm install`). Queda para CI.

## Gobernanza

Puerta global del Plan 13 cerrada; este bloque es código sin activar y requiere aprobación de nivel 2 para seguir. Sin sello HMAC (R-C317-31). Eventos solo propuestos en `EVENT_CATALOG.md`.
