---
id: "prometeo.reply-continuation"
title: "Continuar o regenerar una respuesta incompleta"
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
  - "packages/shared/src/prometeo-html.ts"
  - "apps/api/src/modules/ai-models/ai-models.controller.ts"
  - "apps/web/components/ai/agent-chat-panel.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "tests/unit/prometeo-continuation.test.ts"
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: Continuar o regenerar

## Contexto

Si el modelo corta por longitud, el HTML queda a medias o aparece el texto de respuesta incompleta, el chat marca «Respuesta incompleta» y ofrece Continuar y Regenerar. Esos botones también aparecen en los mensajes anteriores de la misma conversación. Continuar pide el resto sin repetir. Regenerar reenvía el mensaje de la persona.

Esta rama se apoya en el selector de proyecto y en el manifiesto, para registrar la continuación.
