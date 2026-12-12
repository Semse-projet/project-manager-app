---
id: "prometeo.preference-commands"
title: "Cambiar idioma o modo de Prometeo desde el chat"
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
  - "packages/shared/src/prometeo-preferences.ts"
  - "apps/web/components/ai/agent-chat-panel.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
  - "apps/mobile/src/api/profile.ts"
related_tests:
  - "tests/unit/prometeo-preferences.test.ts"
related_endpoints:
  - "PATCH /v1/users/me/profile"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: preferencias desde el chat

## Contexto

Frases como «cambia a modo breve» o «respóndeme en inglés» no se envían al modelo. El chat muestra el cambio y espera confirmación. Al confirmar, se guarda con el PATCH de perfil que ya existe. Cancelar no toca el perfil.

Esta rama se apoya en la exportación a PDF y en el manifiesto.
