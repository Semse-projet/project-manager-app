---
id: "prometeo.job-cards"
title: "Respuestas de obra en tarjetas con acciones"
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
  - packages/shared/src/prometeo-job-cards.ts
  - apps/web/components/ai/prometeo-job-cards.tsx
  - apps/web/components/ai/agent-chat-panel.tsx
  - apps/web/lib/language-context.tsx
  - apps/mobile/src/prometeo/PrometeoJobCards.tsx
  - apps/mobile/src/screens/worker/PrometeoScreen.tsx
  - apps/mobile/src/i18n/prometeo-catalog.ts
related_tests:
  - tests/unit/prometeo-job-cards.test.ts
  - apps/mobile/src/screens/worker/PrometeoScreen.test.tsx
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
  - "POST /v1/prometeo/tools/invoke"
related_events: []
related_agents:
  - prometeo
last_verified: "2026-12-21"
privacyCritical: false
auditLog: false
sse: false
fsmTransicion: false
paymentGovernance: true
---

# Spec: respuestas de obra en tarjetas con acciones

> Contrato SDD 2.0. El propietario eligió esta mejora el 2026-12-21.
> Código, CI, merge, deploy y activación se registran por separado.

## 1. Problema y resultado

**Para quién:** quien conversa con Prometeo en la web o en el chat móvil.

**Problema:** un presupuesto, un cronograma, una lista de evidencias pendientes o una lista de trabajos llega como tabla o texto plano. No se distingue de una respuesta cualquiera y no ofrece abrir el trabajo, exportar o compartir sin salir del hilo.

**Resultado esperado:** cuando la respuesta es de obra, aparece una tarjeta por trabajo o por el conjunto del cronograma o presupuesto, con acciones. Abrir el trabajo navega al momento. Exportar PDF y compartir por WhatsApp no mutan. Aprobar un hito, enviar un mensaje, proponer una liberación y guardar un presupuesto siguen pidiendo confirmación y pasan por el Tool Registry. Lo que no vino en la respuesta queda `[VERIFICAR CON CLIENTE]` o `[VERIFY WITH CLIENT]`.

## 2. Alcance

### Incluido

- Detección en `@semse/shared` a partir de tablas y secciones reconocibles, de `executionResults` / bloques `tool_execution_results`, y de `proposedActions` ya devueltos por el chat.
- Tarjetas en web y móvil, encima de la respuesta. La tabla o el texto original siguen visibles.
- Acciones de navegación, PDF y WhatsApp sin confirmación. Acciones mutables solo con ids o cifras reales y con confirmación.
- Textos ES/EN, español por defecto. En móvil, los botones respetan el modo obra (48 dp).
- La fila de acciones, los chips de seguimiento y el HTML temático se quedan.

### Fuera de alcance

- Inventar montos, fechas, ids o estados.
- Ejecutar una mutación sin confirmación o fuera del Tool Registry.
- Cambios de Prisma, pagos nuevos, producción o merge.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Usuario autenticado | `prometeo.chat` y el permiso de cada herramienta | su conversación y su tenant | ver tarjetas, abrir un trabajo, exportar y compartir | aprobar, enviar, proponer un pago o guardar un presupuesto sin confirmar |

- Tenant boundary: sin lectura nueva. Los ids salen de la respuesta o del contexto ya cargado, y solo si el título coincide con un único trabajo.
- Step-up: `milestones.approve` y `communications.send_client_message` piden confirmación. `payments.propose_release` sigue `human_required`. `jobs.save_drawing_budget` pide confirmación y el origen, el trabajo y las tres cifras.
- Payment governance: este cambio no mueve dinero. El botón de liberación solo propone y reutiliza el registro existente.
- Datos `privacyCritical`: sin cambio de enrutado.

## 4. Escenarios y criterios de aceptación

### P1 — tarjeta de obra

```gherkin
DADO una respuesta con cronograma, presupuesto, evidencias pendientes o lista de trabajos
CUANDO el chat la muestra
ENTONCES hay tarjetas con los valores presentes
Y una celda vacía muestra la marca de verificar
Y la tabla o el texto original siguen debajo
```

### P2 — acciones

```gherkin
DADO una tarjeta con un id de trabajo real
CUANDO la persona pulsa Abrir trabajo
ENTONCES navega sin confirmación
Y PDF y WhatsApp no llaman al registro de herramientas
Y aprobar, enviar, proponer liberación o guardar presupuesto piden confirmación antes de invocar
```

Casos borde:

- [ ] Una respuesta corriente o una tabla de notas no se convierte en tarjeta
- [ ] Un resultado de visión no se trata como trabajo
- [ ] Dos trabajos con el mismo título no reciben un enlace inventado
- [ ] Guardar el presupuesto no aparece si falta el id, el origen o una cifra
- [ ] El modo obra agranda los botones de la tarjeta a 48 dp
- [ ] Español por defecto e inglés si el idioma de la sesión lo es

## 5. Contratos

- API: sin endpoint nuevo. Sigue `POST /v1/ai-models/prometeo/chat` y `POST /v1/prometeo/tools/invoke`.
- Detección: `detectPrometeoJobCards` en `packages/shared/src/prometeo-job-cards.ts`.
- UI web: `apps/web/components/ai/prometeo-job-cards.tsx` dentro del panel.
- UI móvil: `apps/mobile/src/prometeo/PrometeoJobCards.tsx` dentro de `PrometeoScreen`.

## 6. Entrega

Implementación en un PR borrador apilado sobre el adjunto de documentos. Merge, deploy y activación quedan fuera de esta sesión.
