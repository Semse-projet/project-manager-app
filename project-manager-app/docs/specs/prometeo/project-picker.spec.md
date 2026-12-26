---
id: "prometeo.project-picker"
title: "Selector de proyecto dentro del chat"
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
  - "packages/shared/src/prometeo-project-picker.ts"
  - "apps/web/components/ai/agent-chat-panel.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "tests/unit/prometeo-project-picker.test.ts"
related_endpoints:
  - "GET /v1/ai-models/operational-context"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: Selector de proyecto en el chat

## Contexto

Si no hay un proyecto activo y la persona habla de un trabajo, o la respuesta pide un proyecto, el chat muestra los trabajos del resumen de cartera. Elegir uno fija el proyecto de esa conversación. No hace falta salir del chat.

Esta rama se apoya en #1286 y en el manifiesto de capacidades, para registrar el selector en la misma lista.
