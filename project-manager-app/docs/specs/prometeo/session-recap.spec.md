---
id: "prometeo.session-recap"
title: "Recap de la última sesión al abrir Prometeo"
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
  - "packages/shared/src/prometeo-session-recap.ts"
  - "apps/api/src/modules/ai-models/memory/prometeo-memory.service.ts"
  - "apps/web/components/ai/agent-chat-panel.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "tests/unit/prometeo-session-recap.test.ts"
related_endpoints:
  - "GET /v1/ai-models/prometeo/memories"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: Recap al abrir

## Contexto

Al abrir el chat, si hay memoria persistente de esta cuenta, se muestra una tarjeta armada sin modelo: cuándo fue el recuerdo más reciente y de qué hablaba. El botón «Sí, continuemos» envía ese texto. Si no hay recuerdos, no hay tarjeta.

Esta rama se apoya en la continuación de respuestas y en el manifiesto.
