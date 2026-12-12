---
id: "prometeo.project-management-assistant"
title: "Prometeo asistente de gestión de proyectos para contratistas"
domain: "prometeo"
sdd_version: "2.0"
version: "1.0"
status: "IMPLEMENTED"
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
  - "apps/api/src/modules/ai-models/orchestrator/project-management/project-management.prompt.ts"
  - "apps/api/src/modules/ai-models/orchestrator/project-management/project-management.calendar.ts"
  - "apps/api/src/modules/ai-models/orchestrator/project-management/project-management.planner.ts"
  - "apps/api/src/modules/ai-models/orchestrator/prometeo-orchestrator.service.ts"
  - "apps/api/src/modules/ai-models/ai-models.controller.ts"
  - "apps/api/src/modules/ai-models/decision/agent-router.ts"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "apps/api/test/project-management.planner.test.ts"
  - "apps/api/test/prometeo-orchestrator.service.test.ts"
  - "apps/api/test/prometeo-project-management.chat.test.ts"
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
related_events: []
related_agents:
  - "prometeo"
  - "planner"
last_verified: "2026-12-11"
---

# Spec: Prometeo asistente de gestión de proyectos para contratistas

## 1. Problema y resultado

**Para quién:** el contratista que habla con Prometeo (chat `POST /v1/ai-models/prometeo/chat`, incluido PrometeoScreen en móvil).

**Problema:** Prometeo ya estima precios, lista materiales y redacta mensajes sueltos, pero no sigue el oficio de un project manager de obra: no pide los datos de un trabajo nuevo, no arma un cronograma de hitos con reglas de porcentaje, y no cierra con una acción concreta.

**Resultado esperado:** ante un proyecto nuevo, Prometeo pide lo que falta (tipo de trabajo, inicio, duración, monto, condiciones) y, con esos datos, entrega la tabla de hitos, 3 riesgos y un mensaje de confirmación listo para copiar. La respuesta es HTML con los estilos de producto (secciones, tabla, badges, alerta). El idioma sigue al mensaje: español por defecto, inglés si el usuario escribe en inglés.

## 2. Alcance

### Incluido

- Intent `project_management`, persona de Planner, sin reemplazar las personas de Marta, Felix, Pulse, Justus ni el modo contratista de estimados.
- Prompt de producto en `orchestrator/project-management/project-management.prompt.ts`, inyectado por `buildSystemPrompt`.
- Respuesta determinista (sin llamar al modelo) para cronograma, plazo, cuellos de botella, hito de contrato, priorización con los trabajos del contexto y mensajes al cliente.
- Reglas de hitos: 3 a 6, primer hito 20-30%, retención final 10-15%, suma 100%, montos que cierran al centavo, fechas en días hábiles (lunes a viernes; los feriados no se descuentan y el buffer los cubre).
- El contexto operativo ya existente (proyecto, hitos, escrow, trabajos) se puede citar. No se inventan cifras.

### Fuera de alcance

- Unificar el gateway de modelos (SPEC-GTW-001).
- Crear proyectos, hitos o mover escrow desde el chat. El mensaje de cobro es un borrador.
- Memoria de intake más allá de los últimos mensajes de usuario que ya viajan en `history`.
- Feriados de EE.UU. en el calendario.
- Cambiar el enrutado de `schedule_plan`, `client_message`, `estimate_generation` o el escalamiento de «liberar pago».

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance | Puede | No puede |
|---|---|---|---|---|
| Usuario autenticado con `agents:run:create` | `agents:run:create` | su tenant/org | pedir el cronograma y recibir borradores | liberar escrow o aprobar hitos desde este intent |

- Tenant boundary: el contexto operativo sale del actor autenticado, igual que el resto del chat.
- Step-up: no hay acción de dinero. El texto lo dice: no mueve pagos ni libera escrow.
- Datos `privacyCritical`: no. No se agrega un task type ni un slug de modelo.
- Auditoría: la respuesta determinista queda como interacción sintética (`prometeo-project-management`), igual que el reporte operativo. No hay evento de dominio nuevo.

## 4. Escenarios y criterios de aceptación

### P1 — Proyecto nuevo con datos completos

```gherkin
DADO un contratista sin proyecto seleccionado
CUANDO escribe "Proyecto nuevo de pintura, inicio 16/03/2026, dura 3 semanas, monto 8500 USD"
ENTONCES Prometeo responde en modo report, sin llamar al modelo
Y la respuesta trae la tabla (#, Hito, Descripción, Fecha inicio, Fecha fin, % del total, Monto USD)
Y hay entre 3 y 6 hitos, el primero entre 20% y 30%, el último entre 10% y 15%, y los montos suman 8500
Y hay 3 riesgos y un mensaje de confirmación dentro de un bloque pre (texto plano para copiar)
Y la última acción es un siguiente paso recomendado
```

### P2 — Faltan datos

```gherkin
DADO un pedido de cronograma sin monto ni duración
CUANDO Prometeo clasifica project_management
ENTONCES pregunta solo lo que falta, en el idioma del mensaje (español por defecto)
Y no inventa la tabla de montos
```

Casos borde:

- [x] Un estimado, un mensaje genérico al cliente, la agenda o «liberar el pago» siguen en su intent anterior
- [x] Si el usuario abrió a Marta, la persona de Marta se conserva
- [x] Fechas de hito en día hábil; un inicio en fin de semana se corre al lunes
- [x] Email sin emojis; WhatsApp con emojis moderados
- [x] Título de hito de contrato de hasta 50 caracteres
- [x] La priorización usa trabajos del contexto y no inventa montos

## 5. Contratos

### API — `POST /v1/ai-models/prometeo/chat`

```yaml
auth: required
permissions: ["agents:run:create"]
input_schema: prometeoRequestSchema (sin campos nuevos)
output_schema: envelope de chat existente; mode=report cuando la respuesta determinista alcanza
errors:
  400: body inválido, igual que el chat actual
  401: sin actor
  403: sin agents:run:create
effects:
  audit_log: interacción sintética prometeo-project-management
  domain_event: ninguno
  sse: ninguno
  payment_governance: no libera ni retiene escrow; el texto de cobro es un borrador
```

### UI

```yaml
surfaces: ["apps/mobile/src/screens/worker/PrometeoScreen.tsx"]
states:
  - ready
required_behavior:
  - "El subtítulo y el placeholder, en español, indican que se puede pedir un cronograma de hitos"
  - "Si la respuesta es HTML de Prometeo, la web la pinta como árbol React y el móvil en un WebView sin JavaScript"
```

### Agente/Prometeo

```yaml
tools: []
input_schema: mensaje de usuario + contexto operativo de solo lectura
output_schema: HTML saneado (lista blanca de etiquetas y estilos inline). Español por defecto; inglés cuando el mensaje está en inglés. El texto para WhatsApp o email va en un pre.
source_citations_required: false
approval_policy: sin herramientas; los cobros no se ejecutan
forbidden_behavior:
  - inventar montos, fechas o hitos que no estén en el mensaje ni en el contexto
  - liberar escrow o aprobar hitos
  - reemplazar las personas de los otros agentes
```

## 6. FSM, eventos y reconstrucción

- Estado/FSM afectado: ninguno. El chat sigue su envelope (report / runtime).
- Invariantes: `docs/foundation/DOMAIN_INVARIANTS.md` — no se escribe dominio.
- Eventos declarados: ninguno nuevo.
- Productor + outbox atómico: no aplica.
- Consumidores + idempotencia: no aplica.
- Replay/rebuild: no aplica.
- DLQ/compensación: no aplica.

## 7. Datos y migración

- Modelos Prisma: ninguno.
- Migración: no aplica.
- Estrategia expand/contract: no aplica.
- Backfill: no aplica.
- Compatibilidad hacia atrás: los intents anteriores no cambian de task type ni de persona.
- Verificación de drift: no aplica.
- Rollback de código: revertir el intent y los módulos `project-management/`.
- Rollback/forward-fix de datos: no hay datos nuevos.

## 8. Observabilidad, despliegue y activación

- Métricas/SLO: sin métrica nueva. La interacción sintética identifica `modelSlug=prometeo-project-management`.
- Logs/traces/correlation: el request id del chat no cambia.
- Health/readiness: sin cambio.
- Feature flags/allowlists: ninguno. El intent queda en el camino normal del chat al desplegar el SHA.
- Plan de canary: no hay flag. La activación en producción se verifica aparte, después del deploy.
- Evidencia de producción requerida: una conversación real de proyecto nuevo contra el SHA desplegado.
- Señal de rollback: cronogramas con porcentajes fuera de 20-30 / 10-15, o un intent viejo (estimado, agenda, liberar pago) que cambie de ruta.
- Owner operativo: semse-core.

## 9. Tests requeridos

- [x] Unitarios del dominio/proyección
- [ ] Contrato API/BFF
- [x] Permiso denegado y aislamiento tenant/org — el chat reutiliza el permiso y el contexto ya existentes; no hay query nueva
- [x] Validación y conflicto de estado — reparto de hitos y días hábiles
- [ ] Idempotencia/reintento/concurrencia — no hay escritura
- [ ] Migración y compatibilidad — no hay migración
- [ ] UI loading/empty/forbidden/degraded/error — solo cambió el copy de PrometeoScreen; no hay navegador de la app móvil en esta sesión
- [ ] Canary o smoke autenticado en producción

## 10. Mapa de implementación

### API

- `apps/api/src/modules/ai-models/orchestrator/project-management/`
- `apps/api/src/modules/ai-models/orchestrator/prometeo-orchestrator.service.ts`
- `apps/api/src/modules/ai-models/ai-models.controller.ts`
- `apps/api/src/modules/ai-models/decision/agent-router.ts`

### Web

- Sin cambio. El chat web ya llama `POST /v1/ai-models/prometeo/chat`.

### Worker/Packages/DB

- Sin cambio.

### Tests

- `apps/api/test/project-management.planner.test.ts`
- `apps/api/test/prometeo-orchestrator.service.test.ts`
- `apps/api/test/prometeo-project-management.chat.test.ts`

## 11. Investigación externa

- Reporte con tres búsquedas primarias: no se investigó un producto externo. La fuente es el prompt de producto adjunto por el dueño.
- Aplicado ahora: las seis capacidades, el intake y el formato (tabla, viñetas, bloque de código, siguiente paso).
- Backlog: feriados, persistir el cronograma como hitos reales con confirmación humana.
- Descartado: ejecutar pagos o crear el proyecto desde esta respuesta.

## 12. Gates de cierre

- [ ] Spec enlazado por `pnpm spec:index`
- [x] Spec, plan, tasks y checklist coherentes con este alcance
- [x] Tests derivados del spec
- [ ] `pnpm spec:validate:strict` verde en el PR
- [x] Migración no aplica
- [ ] CI `PASS`
- [ ] PR fusionado y SHA registrado
- [ ] Deployment terminal `DEPLOYED`
- [ ] Activación verificada por separado
- [ ] `production_evidence` y `last_verified` de producción actualizados
- [ ] Sólo entonces `status: VERIFIED`
