---
id: "prometeo.follow-up-suggestions"
title: "Sugerencias de seguimiento después de cada respuesta de Prometeo"
domain: "prometeo"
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
  - packages/shared/src/prometeo-suggestions.ts
  - apps/web/components/ai/agent-chat-panel.tsx
  - apps/web/lib/language-context.tsx
  - apps/mobile/src/screens/worker/PrometeoScreen.tsx
  - apps/mobile/src/i18n/prometeo-catalog.ts
related_tests:
  - tests/unit/prometeo-follow-up-suggestions.test.ts
  - tests/unit/prometeo-suggestions.test.ts
  - apps/mobile/src/screens/worker/PrometeoScreen.test.tsx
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

# Spec: sugerencias de seguimiento después de cada respuesta

> Contrato SDD 2.0. El propietario eligió esta mejora el 2026-12-21.
> Código, CI, merge, deploy y activación se registran por separado.

## 1. Problema y resultado

**Para quién:** quien conversa con Prometeo en la web o en el chat móvil.

**Problema:** después de una respuesta hay que inventar la siguiente pregunta. Los chips actuales solo aparecen al abrir el chat y no siguen el contenido de la respuesta ni el trabajo activo.

**Resultado esperado:** al terminar cada respuesta, aparecen 2 o 3 chips de seguimiento derivados de esa respuesta y del trabajo o proyecto activo. Pulsar un chip llena el campo para revisar. El chip no envía ni ejecuta una acción mutable.

## 2. Alcance

### Incluido

- 2–3 chips tras cada respuesta completada de Prometeo, en web y móvil.
- Selección determinista a partir del texto de la respuesta, el trabajo/proyecto activo y los conteos que ya usa `suggestionsFromContext`. Sin llamada extra a un modelo.
- Los chips llenan el compositor para revisión. No envían solos y no disparan PDF, confirmaciones ni herramientas.
- Sin chips en el saludo, mientras la respuesta está pendiente, ni en error.
- Los chips iniciales de apertura se quedan en el chat vacío o en el saludo; no se repiten debajo de cada respuesta.
- Integración debajo de la fila de acciones de #1318. En móvil, los chips respetan el tamaño de modo obra.
- Textos ES/EN en los catálogos, español por defecto.
- Las respuestas de Prometeo siguen usando las plantillas HTML actuales.

### Fuera de alcance

- Detener, editar o regenerar como mejora nueva.
- Adjuntar documentos en móvil.
- Tarjetas de trabajo.
- Cambios de API, Prisma, pagos, producción o merge.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Usuario autenticado | `prometeo.chat` | su conversación y su tenant | ver chips y llenar el campo | ejecutar una acción mutable desde un chip |

- Tenant boundary: sin cambio; los chips se arman en el cliente con la respuesta y el contexto ya cargado.
- Ownership/resource policy: no hay lectura nueva de otro tenant.
- Step-up o aprobación humana: las acciones mutables siguen pidiendo confirmación; un chip no las dispara.
- Datos `privacyCritical`: sin cambio de enrutado. No hay llamada extra al modelo.
- Requisitos de auditoría: sin evento nuevo.

## 4. Escenarios y criterios de aceptación

### P1 — chips después de una respuesta

```gherkin
DADO una respuesta completada de Prometeo
CUANDO el chat muestra esa respuesta
ENTONCES aparecen 2 o 3 chips de seguimiento
Y los chips salen del contenido de la respuesta y del trabajo o proyecto activo
Y pulsar un chip llena el campo y no envía
Y el chip no exporta PDF ni confirma una acción
```

### P2 — cuándo no se muestran

```gherkin
DADO el saludo inicial, una respuesta pendiente o un error
CUANDO el chat pinta ese estado
ENTONCES no hay chips de seguimiento
Y los chips iniciales siguen disponibles solo al abrir, sin repetirse debajo de la respuesta
```

Casos borde:

- [ ] Una respuesta HTML se lee sin etiquetas para elegir chips; la plantilla no se reescribe
- [ ] Si hay evidencias, riesgos o hitos en la respuesta o en el contexto, esos temas tienen prioridad
- [ ] El modo obra agranda los chips de seguimiento a 48 dp
- [ ] Español por defecto e inglés si el idioma de la sesión lo es

## 5. Contratos

- API: sin cambio. Sigue `POST /v1/ai-models/prometeo/chat`.
- UI web: catálogo `apps/web/lib/language-context.tsx`.
- UI móvil: catálogo `apps/mobile/src/i18n/prometeo-catalog.ts`.
- Selección: `followUpSuggestionsFromReply` en `packages/shared/src/prometeo-suggestions.ts`.

## 6. Entrega

Implementación en un PR borrador apilado sobre el modo obra. Merge, deploy y activación quedan fuera de esta sesión.
