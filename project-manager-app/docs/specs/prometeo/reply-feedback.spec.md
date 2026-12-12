---
id: "prometeo.reply-feedback"
title: "Valoración de respuestas de Prometeo"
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
  - "apps/api/src/modules/ai-models/feedback/prometeo-feedback.logic.ts"
  - "apps/api/src/modules/ai-models/feedback/prometeo-feedback.service.ts"
  - "apps/web/components/ai/prometeo-feedback-bar.tsx"
  - "apps/web/app/(app)/admin/prometeo-feedback/page.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "tests/unit/prometeo-feedback.test.ts"
related_endpoints:
  - "POST /v1/ai-models/prometeo/feedback"
  - "GET /v1/ai-models/prometeo/feedback"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: Valoración de respuestas de Prometeo

## Contexto

Cada respuesta del asistente puede recibir un pulgar y un comentario. Se guarda el prompt, la respuesta, una foto del contexto operativo, el modelo y la fecha. Un admin ve las negativas de su tenant.

## Fuera de alcance

No se reutiliza `PrometeoChunkFeedback`: esa tabla valora fragmentos de documentos, no la respuesta del chat.
