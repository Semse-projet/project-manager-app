---
id: "ui.prometeo-mobile-field-mode"
title: "Modo obra en el chat móvil de Prometeo"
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
  - apps/mobile/src/i18n/prometeo-catalog.ts
  - apps/mobile/src/prometeo/PrometeoReplyView.tsx
  - apps/mobile/src/prometeo/PrometeoCopyAsMenu.tsx
  - apps/mobile/src/prometeo/field-mode.ts
related_tests:
  - tests/unit/prometeo-mobile-field-mode.test.ts
  - apps/mobile/src/prometeo/field-mode.test.ts
  - apps/mobile/src/screens/worker/PrometeoScreen.test.tsx
  - apps/mobile/src/screens/worker/PrometeoScreen.dictation.test.tsx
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

# Spec: modo obra en el chat móvil de Prometeo

> Contrato SDD 2.0. El propietario eligió esta mejora el 2026-12-21.
> Código, CI, merge, deploy y activación se registran por separado.

## 1. Problema y resultado

**Para quién:** el profesional que usa Prometeo en la obra, con guantes, sol y las manos ocupadas.

**Problema:** los botones del compositor, el envío, el micrófono, la cámara, el archivo, la fila de acciones y el historial son difíciles de pulsar. El texto de mensajes y del campo es pequeño bajo el sol. La cámara no es la acción rápida principal.

**Resultado esperado:** un interruptor «Modo obra» / «Field mode» en el chat nativo. Al activarlo, los toques miden al menos 48×48 dp, el texto crece sin anular el escalado del sistema, el contraste sube en tema claro y oscuro, la cámara queda como acción principal de un toque y la preferencia queda guardada en el dispositivo.

## 2. Alcance

### Incluido

- Interruptor de modo obra en `PrometeoScreen`.
- Toques de al menos 48×48 dp en compositor, enviar, micrófono, cámara, archivo, fila de acciones e ítems de historial.
- Texto más grande en mensajes y compositor, respetando el escalado de fuente del sistema.
- Estilo de alto contraste para sol, en tema claro y oscuro, con contraste WCAG AA donde sea práctico.
- Cámara como acción rápida principal, visible y de un toque.
- Persistencia de la preferencia en el dispositivo.
- Conservar historial, dictado (llena el campo y no envía), adjuntos, PDF y confirmación de acciones mutables.
- Textos ES/EN en el catálogo móvil, español por defecto.

### Fuera de alcance

- Sugerencias de seguimiento, detener/editar/regenerar como mejora nueva, adjuntar documentos en móvil y tarjetas de trabajo.
- Cambios de API, Prisma, pagos, producción o merge.
- Rediseño del chat web.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Profesional autenticado | `prometeo.chat` | su dispositivo y su tenant | activar el modo obra y seguir usando el chat | saltarse la confirmación de una acción mutable |

- Tenant boundary: sin cambio; el modo obra es una preferencia local del dispositivo.
- Ownership/resource policy: la preferencia no viaja al servidor ni se comparte entre cuentas del mismo teléfono más allá del almacenamiento local de la app.
- Step-up o aprobación humana: las acciones mutables siguen pidiendo confirmación.
- Datos `privacyCritical`: sin cambio de enrutado.
- Requisitos de auditoría: sin evento nuevo.

## 4. Escenarios y criterios de aceptación

### P1 — activar modo obra en la obra

```gherkin
DADO un profesional en PrometeoScreen
CUANDO activa «Modo obra»
ENTONCES los botones del compositor, enviar, micrófono, cámara, archivo, acciones e historial miden al menos 48×48 dp
Y el texto de mensajes y del compositor es más grande
Y la cámara queda como acción principal de un toque
Y el contraste de texto y controles sube en el tema claro y en el oscuro
Y al reabrir la app el modo obra sigue activo
```

### P2 — se conservan las funciones actuales

```gherkin
DADO el modo obra activo
CUANDO la persona dicta, adjunta, exporta PDF, abre el historial o confirma una acción mutable
ENTONCES el dictado llena el campo y no envía
Y el historial, los adjuntos, el PDF y la confirmación siguen disponibles
Y las etiquetas salen del catálogo en español o inglés
```

Casos borde:

- [ ] El escalado de fuente del sistema sigue activo (`allowFontScaling` no se apaga)
- [ ] El compositor envuelve botones si el texto crece
- [ ] Apagar el modo obra restaura el aspecto anterior
- [ ] Una preferencia corrupta en el dispositivo se trata como apagada

## 5. Contratos

- API: sin cambio. Sigue `POST /v1/ai-models/prometeo/chat`.
- UI: textos en `apps/mobile/src/i18n/prometeo-catalog.ts`.
- Persistencia: AsyncStorage, clave local del modo obra.
- Accesibilidad: toques ≥ 48 dp; contraste AA de texto normal ≥ 4.5:1 en la paleta de modo obra.

## 6. Entrega

Implementación en un PR borrador apilado sobre el historial de conversaciones. Merge, deploy y activación quedan fuera de esta sesión. La UI nativa se ve en un build de la app.
