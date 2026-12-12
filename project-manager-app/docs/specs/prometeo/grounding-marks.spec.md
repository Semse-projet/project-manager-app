---
id: "prometeo.grounding-marks"
title: "Marca de dato verificado o conocimiento general en Prometeo"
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
  - "packages/shared/src/prometeo-grounding.ts"
  - "apps/web/components/ai/agent-chat-panel.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "tests/unit/prometeo-grounding.test.ts"
related_endpoints: []
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: marca de confianza

## Contexto

Si la respuesta cita el título de un trabajo de la cuenta, se muestra «dato verificado». Si no cita ninguno, se muestra «conocimiento general». Una respuesta larga que cita un trabajo muestra las dos marcas. El historial usa la misma regla. No cambia el texto de la respuesta.

Esta rama se apoya en las preferencias desde el chat y en el manifiesto.
