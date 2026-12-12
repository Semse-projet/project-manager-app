---
id: "prometeo.user-memory"
title: "Memoria persistente de Prometeo por usuario y proyecto"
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
  - "apps/api/src/modules/ai-models/memory/prometeo-memory.logic.ts"
  - "apps/api/src/modules/ai-models/memory/prometeo-memory.service.ts"
  - "apps/api/src/modules/ai-models/ai-models.controller.ts"
  - "apps/web/components/ai/prometeo-memory-panel.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "tests/unit/prometeo-memory.test.ts"
related_endpoints:
  - "GET /v1/ai-models/prometeo/memories"
  - "POST /v1/ai-models/prometeo/memories"
  - "DELETE /v1/ai-models/prometeo/memories/:id"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: Memoria persistente de Prometeo por usuario y proyecto

## Contexto

Prometeo hoy solo ve el historial de la conversación en curso. El dueño pidió recordar decisiones, preferencias y contexto entre sesiones, por usuario y por proyecto, y poder verlos y borrarlos.

## Alcance

- Tabla `PrometeoUserMemory`, siempre con `tenantId` y `userId`.
- No se usa `AgentMemory`: esa tabla se lista por proyecto sin filtrar usuario.
- El chat inyecta un resumen corto. El mensaje se trata como dato, no como instrucción.
- Ver y borrar en el chat web y en PrometeoScreen.

## Fuera de alcance

No se guarda la transcripción completa. No hay memoria compartida entre usuarios del mismo proyecto.
