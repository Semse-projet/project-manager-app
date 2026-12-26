---
id: "prometeo.conversation-history"
title: "Historial de conversaciones guardadas de Prometeo"
domain: "prometeo"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-core"
risk: "medium"
code_status: "COMPLETE"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "PENDING"
feature_flags: []
production_evidence: []
related_files:
  - apps/api/src/modules/ai-models/conversations/prometeo-conversation.logic.ts
  - apps/api/src/modules/ai-models/conversations/prometeo-conversation.service.ts
  - apps/api/src/modules/ai-models/ai-models.controller.ts
  - packages/db/prisma/schema.prisma
  - packages/schemas/src/prometeo-conversation.schema.ts
  - apps/web/components/ai/agent-chat-panel.tsx
  - apps/web/components/ai/prometeo-history-panel.tsx
  - apps/mobile/src/screens/worker/PrometeoScreen.tsx
related_tests:
  - tests/unit/prometeo-conversation-history.test.ts
  - apps/api/test/prometeo-conversation-history.test.ts
  - tests/unit/prometeo-unified-surface.test.ts
  - tests/unit/prometeo-mobile-chat.test.ts
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
  - "GET /v1/ai-models/prometeo/conversations"
  - "GET /v1/ai-models/prometeo/conversations/:id"
  - "PATCH /v1/ai-models/prometeo/conversations/:id"
  - "DELETE /v1/ai-models/prometeo/conversations/:id"
related_events: []
related_agents:
  - prometeo
last_verified: "2026-12-21"
privacyCritical: false
auditLog: false
sse: false
fsmTransicion: false
paymentGovernance: false
---

# Spec: historial de conversaciones guardadas de Prometeo

> Contrato SDD 2.0. El propietario eligió esta mejora el 2026-12-21.
> Código, CI, merge, deploy y activación se registran por separado.

## 1. Problema y resultado

**Para quién:** cualquier persona autenticada que habla con Prometeo en la web o en la app móvil.

**Problema:** Prometeo no conserva conversaciones pasadas. No hay lista, búsqueda ni forma de retomar un chat de otro día. Salir de la pantalla o recargar pierde el hilo. La memoria de cuenta guarda hechos, no la transcripción.

**Resultado esperado:** cada conversación queda guardada en el servidor para el usuario firmado y su tenant, con título, fecha y trabajo cuando aplica. Se puede listar, buscar, abrir, renombrar, borrar con confirmación y empezar una nueva.

## 2. Alcance

### Incluido

- Persistencia por `tenantId` + `userId`, con `projectId` cuando el chat lo tiene.
- Tabla propia `PrometeoConversation`. No se reutiliza `PrometeoUserMemory` (hechos), `ConversationSession` (asistente de publicación) ni `CommunicationThread` (mensajería entre personas).
- El chat existente sigue aceptando `threadId` e `history`. Tras cada respuesta, el servidor añade el turno a la conversación de ese hilo.
- Si el cliente reanuda solo con `threadId` y sin historial, el servidor usa los turnos guardados de esa conversación, con los mismos topes actuales.
- Web (chat unificado) y móvil (#1322): panel de historial con título, fecha y trabajo; abrir/reanudar; nueva; renombrar; borrar con confirmación; búsqueda simple por título o texto.
- Al abrir el chat, se reanuda la conversación más reciente de esa cuenta si existe.
- Textos ES/EN, español por defecto, vía catálogos.
- Se conservan memoria, valoración, copia/compartir, PDF, adjuntos, lectura de planos y acciones mutables con confirmación.
- Las respuestas de Prometeo siguen usando las plantillas HTML actuales.

### Fuera de alcance

- Modo campo, sugerencias de seguimiento, detener/editar/regenerar extra, adjuntar documentos en móvil, tarjetas de trabajo.
- Compartir conversaciones entre usuarios o ver chats ajenos, incluso para admin.
- Purga automática a 90 días (queda como retención operativa posterior).
- Streaming, merge, deploy o producción.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Usuario autenticado | `agents:run:create` + `prometeo.chat` | su `tenantId` y su `userId` | listar, abrir, renombrar y borrar sus conversaciones | ver o mutar chats de otro usuario u otro tenant |

- Tenant boundary: toda lectura y escritura filtra `tenantId` y `userId` del contexto autenticado.
- Ownership/resource policy: un `threadId` ajeno no se reutiliza; el chat abre un hilo nuevo.
- Step-up o aprobación humana: borrar pide confirmación en la UI; no es una acción de pagos.
- Datos `privacyCritical`: sin cambio de enrutado.
- Requisitos de auditoría: sin evento nuevo. El borrado es del propio usuario sobre su transcripción.

## 4. Escenarios y criterios de aceptación

### P1 — guardar y retomar

```gherkin
DADO un usuario autenticado que envía un mensaje a Prometeo
CUANDO recibe la respuesta y más tarde vuelve a abrir el chat
ENTONCES la conversación aparece en el historial con título, fecha y trabajo si lo había
Y al abrirla ve los mismos turnos y puede seguir con el mismo threadId
```

### P2 — aislamiento, renombrar y borrar

```gherkin
DADO dos usuarios del mismo tenant y un usuario de otro tenant
CUANDO listan, abren, renombran o borran
ENTONCES cada uno ve solo sus conversaciones
Y borrar pide confirmación y no afecta recuerdos ni valoraciones
```

Casos borde:

- [ ] Un `threadId` de otro usuario no filtra ni pisa su conversación
- [ ] Recargar o salir de la pantalla no pierde el hilo guardado
- [ ] La búsqueda por título o texto no cruza tenant ni usuario
- [ ] Fallo al persistir no tumba la respuesta del chat
- [ ] Nueva conversación deja el hilo anterior en el historial

## 5. Contratos

- `GET /v1/ai-models/prometeo/conversations?q=&projectId=`
- `GET /v1/ai-models/prometeo/conversations/:id`
- `PATCH /v1/ai-models/prometeo/conversations/:id` `{ title }`
- `DELETE /v1/ai-models/prometeo/conversations/:id`
- `POST /v1/ai-models/prometeo/chat` sigue igual; persiste el turno
- UI web: `apps/web/lib/language-context.tsx`
- UI móvil: `apps/mobile/src/i18n/prometeo-catalog.ts`

## 6. Entrega

Implementación en un PR borrador con base `cursor/prometeo-mobile-chat-da3a`. Merge, deploy y activación quedan fuera de esta sesión.
