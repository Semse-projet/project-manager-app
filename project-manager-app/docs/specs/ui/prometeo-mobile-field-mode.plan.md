---
type: plan
feature: "Modo obra en el chat móvil de Prometeo"
domain: "ui"
spec: "docs/specs/ui/prometeo-mobile-field-mode.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/prometeo-field-mode-3cd5"
date: "2026-12-21"
---

# Plan técnico: modo obra en el chat móvil de Prometeo

## 1. Snapshot de verdad

- Base: `cursor/prometeo-conversation-history-0ca4` @ `9888fd79573fd05fc90adea453c23991ae9b69aa`
- SHA desplegado API: no consultado (fuera de alcance)
- SHA desplegado Web: no consultado (fuera de alcance)
- Estado de servicios: no consultado
- Estado de migraciones: no aplica
- Flags/allowlists: no aplica
- Drift o deuda previa: el compositor usa `minHeight` 44 y botones con padding 6–10. El texto de respuesta usa `lineHeight` 22. La cámara comparte el mismo botón pequeño que galería y micrófono. No hay preferencia de modo obra.

## 2. Constitution check

- [x] Spec aprobado antes de código (elección explícita del propietario)
- [x] Tenant/org/ownership y RBAC definidos (preferencia local; sin cambio de backend)
- [x] Evidence/Payment Governance revisados si aplica (adjuntos y acciones mutables sin cambio de contrato)
- [x] Audit/events definidos para cambios críticos (sin cambio)
- [x] Tests preceden implementación
- [x] No se expone secreto ni se agrega backend paralelo
- [x] Código, CI, merge, deploy y activación se medirán por separado

## 3. Arquitectura y autoridad

- Preferencia: AsyncStorage en el dispositivo, mismo patrón que el timer local
- Tema: overlay de alto contraste sobre `useTheme()`, sin reescribir tokens globales
- UI: `PrometeoScreen`, `PrometeoReplyView`, `PrometeoCopyAsMenu`
- Catálogo: `apps/mobile/src/i18n/prometeo-catalog.ts`
- Chat: contrato existente `POST /v1/ai-models/prometeo/chat`

## 4. Datos y migración

- Cambio Prisma: ninguno
- Persistencia: clave local `semse.prometeo.fieldMode`

## 5. Verificación

- Tests unitarios de paleta, contraste, persistencia y contrato de pantalla
- Jest de interruptor, toques, cámara principal, persistencia y dictado
- `pnpm typecheck` y `pnpm --filter @semse/mobile test`
