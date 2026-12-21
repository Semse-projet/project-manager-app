---
type: plan
feature: "Historial de conversaciones guardadas de Prometeo"
domain: "prometeo"
spec: "docs/specs/prometeo/conversation-history.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/prometeo-conversation-history-0ca4"
date: "2026-12-21"
---

# Plan técnico: historial de conversaciones guardadas

## 1. Snapshot de verdad

- Base: `origin/cursor/prometeo-mobile-chat-da3a` @ `d079c437a63cfcd6fa4d7955094b6d3f4d9b45ed`
- SHA desplegado API: no consultado (fuera de alcance)
- SHA desplegado Web: no consultado (fuera de alcance)
- Estado de servicios: no consultado
- Estado de migraciones: hace falta una tabla nueva
- Flags/allowlists: no aplica
- Drift o deuda previa: `packages/shared/src/prometeo-chat-history.ts` documenta que el servidor no conserva el texto. `PrometeoUserMemory` guarda hechos. El chat web y el móvil viven en estado de React y se pierden al salir o recargar. `threadId` ya viaja en `POST /v1/ai-models/prometeo/chat`.

## 2. Constitution check

- [x] Spec aprobado antes de código (elección explícita del propietario)
- [x] Tenant/org/ownership y RBAC definidos
- [x] Evidence/Payment Governance revisados si aplica (sin cambio de pagos; adjuntos se conservan)
- [x] Audit/events definidos para cambios críticos (sin evento nuevo)
- [x] Tests preceden implementación
- [x] No se expone secreto ni se agrega backend paralelo
- [x] Código, CI, merge, deploy y activación se medirán por separado

## 3. Arquitectura y autoridad

- Escritura: `PrometeoConversationService` desde `POST /prometeo/chat` y los endpoints de historial
- Lectura: mismos endpoints, siempre con `tenantId` + `userId`
- Chat: se mantiene el contrato actual; el servidor hidrata historial si el cliente solo manda `threadId`
- Web: BFF `/api/semse/prometeo/conversations` + panel en el chat unificado
- Móvil: `apps/mobile/src/api/prometeo.ts` + panel en `PrometeoScreen`
- Por qué no reutilizar otras tablas: memoria = hechos; `ConversationSession` = publicación de trabajos; `CommunicationThread` = mensajería humana

## 4. Datos y migración

- Modelo `PrometeoConversation`: `id` (= `threadId`), `tenantId`, `userId`, `projectId?`, `title`, `messages` JSON, `searchText`, timestamps
- Relación `Tenant.prometeoConversations`
- Migración aditiva `20261221190000_prometeo_conversation_history`
- Rollback: dejar de escribir; la tabla puede quedar inerte. No hay backfill de chats anteriores porque no existían en servidor

## 5. UI

- Panel de historial junto a memoria
- Acciones: abrir, nueva, renombrar, borrar con confirmación, buscar
- Reanudar la más reciente al abrir
- Conservar el resto del chat

## 6. Pruebas

- Lógica pura: título, recorte, alcance, búsqueda
- Servicio/controlador: aislamiento tenant/usuario
- Contratos de UI web y móvil, catálogos ES/EN
