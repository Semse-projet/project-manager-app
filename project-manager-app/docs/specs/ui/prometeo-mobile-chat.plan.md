---
type: plan
feature: "Rehacer el chat móvil de Prometeo: burbujas, campo abajo e historial"
domain: "ui"
spec: "docs/specs/ui/prometeo-mobile-chat.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/prometeo-mobile-chat-da3a"
date: "2026-12-21"
---

# Plan técnico: chat móvil nativo de Prometeo

## 1. Snapshot de verdad

- Base: `origin/main` @ `0d0529a85257834c137af2eef71b1d3300088a5d`
- SHA desplegado API: no consultado (fuera de alcance)
- SHA desplegado Web: no consultado (fuera de alcance)
- Estado de servicios: no consultado
- Estado de migraciones: no aplica
- Flags/allowlists: no aplica
- Drift o deuda previa: `PrometeoScreen` usa un solo `ScrollView` con el campo encima del historial. `chatWithPrometeo` ya declara `threadId` y la pantalla no lo envía. `history` existe en el schema y en la web (`buildChatHistory`) y el móvil no lo manda. Los adjuntos van siempre `[]`.

## 2. Constitution check

- [x] Spec aprobado antes de código (elección explícita del propietario)
- [x] Tenant/org/ownership y RBAC definidos (sin cambio de backend)
- [x] Evidence/Payment Governance revisados si aplica (adjunto reusa presign; acciones mutables siguen con confirmación)
- [x] Audit/events definidos para cambios críticos (sin cambio)
- [x] Tests preceden implementación
- [x] No se expone secreto ni se agrega backend paralelo
- [x] Código, CI, merge, deploy y activación se medirán por separado

## 3. Arquitectura y autoridad

- Chat: `POST /v1/ai-models/prometeo/chat` (`threadId`, `history`, `attachments`)
- Historial: `packages/shared/src/prometeo-chat-history.ts`, mismos topes que `PROMETEO_HISTORY_MAX_*`
- Adjuntos: `presignEvidenceUpload` + `uploadToPresignedUrl` ya usados en evidencias
- Catálogo: `apps/mobile/src/i18n/prometeo-catalog.ts`
- Render HTML: `parsePrometeoHtml` + vista nativa tematizada
- Copia: menú de formatos + `Share.share` (adaptación móvil del menú web)

## 4. Datos y migración

- Cambio Prisma: ninguno

## 5. UI

- `KeyboardAvoidingView` con transcripción y compositor fijo
- Burbujas usuario (`brandDim`) y asistente (`surface`)
- Memoria, chips, recap y selector de trabajo quedan en la transcripción
- Compositor: campo, dictado, cámara, galería, enviar

## 6. Verificación

- Tests unitarios de historial, catálogo y contrato de la pantalla
- Jest de `PrometeoScreen`
- `pnpm typecheck` y `pnpm test:unit`
- Capturas si Expo web o un render nativo está disponible
