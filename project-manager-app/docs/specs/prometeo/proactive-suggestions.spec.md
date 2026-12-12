---
id: "prometeo.proactive-suggestions"
title: "Sugerencias de Prometeo al abrir el chat"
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
  - "packages/shared/src/prometeo-suggestions.ts"
  - "apps/web/components/ai/agent-chat-panel.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "tests/unit/prometeo-suggestions.test.ts"
related_endpoints:
  - "GET /v1/ai-models/operational-context"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: Sugerencias al abrir el chat

## Contexto

Al abrir el chat se muestran hasta 3 prompts armados con los conteos que ya trae el contexto operativo: evidencias por revisar, trabajos esperando, disputas y hitos. No hay llamada a un modelo. Pulsar un chip envía ese texto. Si un conteo es cero, el chip no inventa la cifra. El texto es español por defecto e inglés si el idioma de la sesión lo es.
