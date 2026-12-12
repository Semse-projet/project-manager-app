---
id: "prometeo.pdf-export"
title: "Exportar una conversación o una respuesta de Prometeo a PDF"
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
  - "packages/shared/src/prometeo-pdf.ts"
  - "apps/web/components/ai/agent-chat-panel.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "tests/unit/prometeo-pdf.test.ts"
related_endpoints: []
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: PDF de Prometeo

## Contexto

El chat puede bajar una respuesta o la conversación como PDF. La marca SEMSE se dibuja en la primera página. En web se descarga el archivo. En móvil se comparte con el visor del sistema, usando `expo-file-system` y `expo-sharing` en la versión de Expo 57. Exportar no envía un mensaje.

Esta rama se apoya en el recap de sesión y en el manifiesto.
