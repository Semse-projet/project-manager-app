---
id: "ui.prometeo-mobile-chat"
title: "Rehacer el chat móvil de Prometeo: burbujas, campo abajo e historial"
domain: "ui"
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
  - apps/mobile/src/screens/worker/PrometeoScreen.tsx
  - apps/mobile/src/api/prometeo.ts
  - apps/mobile/src/i18n/prometeo-catalog.ts
  - apps/mobile/src/prometeo/PrometeoReplyView.tsx
  - apps/mobile/src/prometeo/PrometeoCopyAsMenu.tsx
  - packages/shared/src/prometeo-chat-history.ts
related_tests:
  - tests/unit/prometeo-mobile-chat.test.ts
  - tests/unit/prometeo-message.test.ts
  - tests/unit/prometeo-widget-real-chat.test.ts
  - apps/mobile/src/screens/worker/PrometeoScreen.test.tsx
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
  - "POST /v1/ai-models/prometeo/feedback"
  - "POST /v1/evidence/presign"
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

# Spec: chat móvil nativo de Prometeo

> Contrato SDD 2.0. El propietario eligió esta mejora el 2026-12-21.
> Código, CI, merge, deploy y activación se registran por separado.

## 1. Problema y resultado

**Para quién:** el profesional que usa Prometeo en la app nativa.

**Problema:** la pantalla apila encabezado, memoria, campo y luego las respuestas. El mensaje del usuario no tiene burbuja. Cada pregunta sale sin `threadId` ni historial. La etiqueta «Respuesta» queda en español. Los cuatro botones de copia abren la hoja de compartir. La valoración y las acciones solo aparecen en la última respuesta. Las tablas se aplanan y se pierden los estilos de la plantilla HTML.

**Resultado esperado:** un chat real: transcripción arriba con lo más nuevo abajo, compositor fijo abajo, burbujas, contexto de conversación, acciones en cada respuesta y textos ES/EN.

## 2. Alcance

### Incluido

- Transcripción arriba, compositor fijo abajo (micrófono, adjuntar, enviar).
- Burbujas de usuario y de Prometeo con el tema claro/oscuro de la app.
- Enviar `threadId` e historial con el mismo contrato que ya usa la web (`POST /v1/ai-models/prometeo/chat`).
- Valoración Útil/No útil y acciones en cada respuesta, con un menú «Copiar como…» adaptado a compartir en el teléfono.
- Catálogo ES/EN, español por defecto.
- Tablas como tablas y estructura HTML de la plantilla, tematizada.
- Conservar memoria, dictado (llena el campo, no envía), adjuntos de cámara/galería, PDF, lectura de planos vía adjunto de imagen, continuar/regenerar y acciones mutables con confirmación.
- Autoscroll al último mensaje, que se detiene si la persona sube a leer.

### Fuera de alcance

- Streaming SSE.
- Selector de documentos PDF/Office (hace falta un módulo nativo nuevo).
- Cambios de Prisma, pagos, producción o merge.
- Rediseño del chat web.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Profesional autenticado | `prometeo.chat` | su tenant | conversar, valorar, adjuntar y exportar | ejecutar una acción mutable sin confirmar |

- Tenant boundary: el token de la sesión; el historial lo reenvía el cliente, igual que la web.
- Ownership/resource policy: recuerdos y feedback de la cuenta firmada.
- Step-up o aprobación humana: las acciones mutables siguen pidiendo confirmación.
- Datos `privacyCritical`: sin cambio de enrutado.
- Requisitos de auditoría: sin evento nuevo.

## 4. Escenarios y criterios de aceptación

### P1 — conversación con contexto

```gherkin
DADO un profesional en PrometeoScreen
CUANDO envía un segundo mensaje
ENTONCES la petición incluye threadId de la respuesta anterior e history con los turnos previos
Y el mensaje del usuario aparece en una burbuja encima de la respuesta
```

### P2 — compositor, idioma y lectura

```gherkin
DADO el chat con respuestas
CUANDO la persona abre Copiar como, valora o cambia el idioma del dispositivo a inglés
ENTONCES el menú ofrece texto, Markdown, WhatsApp y email y comparte el formato elegido
Y Útil/No útil aparece en cada respuesta
Y las etiquetas salen del catálogo en inglés
Y una tabla HTML se pinta como tabla
```

Casos borde:

- [ ] El dictado llena el campo y no llama a `chatWithPrometeo`
- [ ] Si la persona se aleja del final, el autoscroll no la persigue
- [ ] Una acción mutable pide confirmación
- [ ] Un adjunto de cámara o galería se sube con el presign ya existente y viaja en `attachments`

## 5. Contratos

- API: `POST /v1/ai-models/prometeo/chat` acepta `threadId`, `history` y `attachments`.
- Historial: máximo 10 turnos y 2000 caracteres por turno, igual que la web.
- UI: textos en `apps/mobile/src/i18n/prometeo-catalog.ts`.
- Adjuntos: `POST /v1/evidence/presign` + PUT al upload ya usado por evidencias.

## 6. Entrega

Implementación en un PR borrador. Merge, deploy y activación quedan fuera de esta sesión. La UI nativa se ve en un build o en Expo; no hay despliegue web de esta pantalla.
