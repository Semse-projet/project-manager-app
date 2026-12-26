---
id: "prometeo.stop-edit-regenerate"
title: "Detener, editar y regenerar en el chat de Prometeo"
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
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - packages/shared/src/prometeo-thread-edit.ts
  - packages/schemas/src/prometeo-runtime.schema.ts
  - apps/web/components/ai/agent-chat-panel.tsx
  - apps/web/lib/language-context.tsx
  - apps/mobile/src/screens/worker/PrometeoScreen.tsx
  - apps/mobile/src/i18n/prometeo-catalog.ts
  - apps/api/src/modules/ai-models/ai-models.controller.ts
  - apps/api/src/modules/ai-models/conversations/prometeo-conversation.service.ts
related_tests:
  - tests/unit/prometeo-stop-edit-regenerate.test.ts
  - tests/unit/prometeo-continuation.test.ts
  - apps/mobile/src/screens/worker/PrometeoScreen.test.tsx
  - apps/api/test/prometeo-conversation-history.test.ts
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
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

# Spec: detener, editar y regenerar

> Contrato SDD 2.0. El propietario eligió esta mejora el 2026-12-21.
> Código, CI, merge, deploy y activación se registran por separado.

## 1. Problema y resultado

**Para quién:** quien conversa con Prometeo en la web o en el chat móvil.

**Problema:** mientras Prometeo escribe no se puede detener la respuesta. Un mensaje ya enviado no se puede corregir. Regenerar solo aparece si la respuesta se cortó.

**Resultado esperado:** se puede detener una respuesta en curso, editar un mensaje propio y regenerar cualquier respuesta completada. El hilo visible, el historial enviado al API y el historial guardado quedan alineados.

## 2. Alcance

### Incluido

- Mientras Prometeo responde, el botón Enviar pasa a Detener. En web cancela con `AbortController`. En móvil cancela la petición en curso.
- Detener conserva el mensaje del usuario, no borra la conversación y muestra una nota bilingüe con Reintentar.
- Editar un mensaje propio (control en web, pulsación larga o control en móvil), confirmar si hay turnos posteriores y reenviar. El hilo continúa desde ese punto.
- Regenerar en cualquier respuesta completada, no solo en las cortadas. Continuar sigue solo cuando la respuesta quedó incompleta.
- Si hay una versión anterior de la respuesta, se puede ver.
- El historial enviado al API y el historial guardado de #1323 se reemplazan desde el punto de edición o regeneración.
- Encaja con la fila de acciones y los chips de seguimiento. En móvil respeta el modo obra.
- Textos ES/EN, español por defecto. El dictado llena el campo y no envía. Las acciones mutables siguen pidiendo confirmación.

### Fuera de alcance

- Adjuntar documentos en móvil.
- Tarjetas de trabajo.
- Merge, deploy, producción o pagos.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Usuario autenticado | `prometeo.chat` | su conversación y su tenant | detener, editar y regenerar su hilo | reescribir la conversación de otro usuario o tenant |

- Tenant boundary: `replaceStoredHistory` solo reescribe la conversación del `userId` y `tenantId` autenticados.
- Ownership: un `threadId` ajeno no se reescribe; el chat abre un hilo nuevo como hoy.
- Step-up: las acciones mutables siguen pidiendo confirmación. Editar pide confirmación porque reemplaza turnos posteriores.
- Datos `privacyCritical`: sin cambio de enrutado.
- Auditoría: sin evento nuevo.

## 4. Escenarios y criterios de aceptación

### P1 — detener

```gherkin
DADO que Prometeo está respondiendo
CUANDO el usuario pulsa Detener
ENTONCES se cancela la petición en curso
Y el mensaje del usuario permanece
Y aparece una nota de respuesta detenida con Reintentar
Y la conversación no se pierde
```

### P2 — editar

```gherkin
DADO un mensaje propio anterior
CUANDO el usuario lo edita y reenvía
ENTONCES el hilo visible continúa desde ese mensaje
Y los turnos posteriores se reemplazan
Y el historial enviado al API y el historial guardado coinciden con el hilo visible
```

### P3 — regenerar

```gherkin
DADO una respuesta completada de Prometeo
CUANDO el usuario pulsa Regenerar
ENTONCES se pide otra respuesta para el mismo mensaje
Y Regenerar no depende de que la respuesta esté cortada
```

Casos borde:

- [ ] El dictado llena el campo y no envía
- [ ] Un chip de seguimiento sigue llenando el campo y no envía
- [ ] El modo obra agranda Detener, Editar y Regenerar a 48 dp
- [ ] Español por defecto e inglés si el idioma de la sesión lo es

## 5. Contratos

- API: `POST /v1/ai-models/prometeo/chat` acepta `replaceStoredHistory` y `replaceStoredMessages` para alinear el historial guardado.
- UI web: catálogo `apps/web/lib/language-context.tsx`.
- UI móvil: catálogo `apps/mobile/src/i18n/prometeo-catalog.ts`.
- Recorte del hilo: `packages/shared/src/prometeo-thread-edit.ts`.

## 6. Entrega

Implementación en un PR borrador apilado sobre las sugerencias de seguimiento. Merge, deploy y activación quedan fuera de esta sesión.
