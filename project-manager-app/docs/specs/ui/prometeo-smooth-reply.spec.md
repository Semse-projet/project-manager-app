---
id: "ui.prometeo-smooth-reply"
title: "Mostrar las respuestas de Prometeo sin el parpadeo del revelado falso"
domain: "ui"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-core"
risk: "low"
code_status: "COMPLETE"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - apps/web/app/components/prometeo/AssistantReply.tsx
  - apps/web/components/ai/agent-chat-panel.tsx
  - packages/shared/src/prometeo-message.ts
related_tests:
  - tests/unit/prometeo-smooth-reply.test.ts
  - tests/unit/prometeo-message.test.ts
  - tests/unit/prometeo-reply-actions.test.ts
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
related_events: []
related_agents:
  - prometeo
last_verified: "2026-12-20"
privacyCritical: false
auditLog: false
sse: false
fsmTransicion: false
paymentGovernance: false
---

# Spec: aparición suave de las respuestas de Prometeo

> Contrato SDD 2.0. El propietario eligió esta mejora el 2026-12-20.
> Código, CI, merge, deploy y activación se registran por separado.

## 1. Problema y resultado

**Para quién:** cualquier persona autenticada que lee una respuesta de Prometeo en el chat web unificado.

**Problema:** `POST /v1/ai-models/prometeo/chat` entrega el JSON completo. Mientras espera, el chat muestra «Escribiendo…». Al llegar el cuerpo, un revelado falso avanza 48–180 caracteres por fotograma. Una respuesta HTML de ~614 caracteres termina en ~5 fotogramas (~84 ms) y una Markdown de ~1290 en ~184 ms: se percibe como un parpadeo. Además el visor hace scroll en cada fotograma.

**Resultado esperado:** se mantiene «Escribiendo…» / «Writing…» mientras llega la respuesta. Después aparece el texto completo, con tablas, bloques de código, plantillas HTML y la fila de acciones intactos, mediante un fundido/deslizamiento corto. El autoscroll sigue el final y se detiene si la persona sube a leer. Con `prefers-reduced-motion` no hay animación de aparición.

## 2. Alcance

### Incluido

- Quitar el revelado falso por fotograma en el chat web unificado.
- Mostrar la respuesta completa de una vez, con transición corta y sutil.
- Conservar el indicador de espera bilingüe.
- Quitar el bucle de scroll por fotograma; conservar el autoscroll que se detiene al subir.
- Respetar `prefers-reduced-motion`.
- Dejar intactos el contrato JSON de la API, el BFF `/api/semse/cortex/chat` y el cliente móvil.

### Fuera de alcance

- Streaming real de tokens (SSE) desde la API, el gateway o los proveedores.
- Fidelidad de PDF/copia.
- Rediseño del chat móvil nativo.
- Cambios de Prisma, pagos o producción.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Usuario autenticado | `prometeo.chat` | su tenant | leer la respuesta completa en el chat web | alterar el HTML persistido, el PDF o el contrato JSON |

- Tenant boundary: sin cambio.
- Ownership/resource policy: sin cambio.
- Step-up o aprobación humana: sin cambio.
- Datos `privacyCritical`: sin cambio.
- Requisitos de auditoría: sin cambio.

## 4. Escenarios y criterios de aceptación

### P1 — la respuesta aparece completa y sin parpadeo

```gherkin
DADO que el chat espera POST /v1/ai-models/prometeo/chat
CUANDO llega el JSON completo
ENTONCES se oculta «Escribiendo…»
Y se pinta la respuesta completa, no un recorte por fotograma
Y las tablas, los bloques de código y las plantillas HTML se ven enteros
Y la fila de acciones aparece junto con la respuesta
```

### P2 — autoscroll y movimiento reducido

```gherkin
DADO el visor del chat
CUANDO llega una respuesta y la persona no se alejó del final
ENTONCES el visor sigue el final sin un bucle de scroll por fotograma
Y si la persona subió a leer, el visor no la persigue
Y con prefers-reduced-motion la respuesta aparece sin fundido ni deslizamiento
```

Casos borde:

- [ ] Respuesta HTML de plantilla y respuesta Markdown
- [ ] El saludo inicial no anima ni muestra la fila de acciones
- [ ] El cliente móvil y el POST JSON siguen iguales
- [ ] Un fallo de red sigue mostrando el aviso degradado, sin revelado

## 5. Contratos

- API: `POST /v1/ai-models/prometeo/chat` sigue devolviendo el envelope JSON. No se añade SSE.
- BFF: `/api/semse/cortex/chat` sigue siendo JSON.
- Móvil: `apps/mobile/src/api/prometeo.ts` no cambia.
- UI: el chat unificado pinta `AssistantReply` con el cuerpo completo.

## 6. Entrega

Implementación en un PR borrador con base `cursor/prometeo-reply-actions-1a35`. Merge, deploy y activación quedan fuera de esta sesión.
