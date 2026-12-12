---
id: "prometeo.voice-dictation"
title: "Dictado de voz en el chat de Prometeo"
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
  - "packages/shared/src/prometeo-dictation.ts"
  - "apps/web/lib/use-prometeo-dictation.ts"
  - "apps/web/components/ai/agent-chat-panel.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "tests/unit/prometeo-dictation.test.ts"
related_endpoints: []
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: Dictado de voz en el chat

## Contexto

Quien trabaja en obra y lleva guantes puede dictar el mensaje de Prometeo. En web se usa la Web Speech API y, si el navegador no la tiene, el botón explica que hay que escribir. En móvil se usa el reconocedor del sistema mediante `expo-speech-recognition` 57.1.1, la versión alineada con Expo SDK 57. `expo-speech` solo sintetiza voz y no transcribe. El idioma es es-US o en-US según el idioma de la sesión. El texto transcrito queda en el campo para revisarlo. Nunca se envía solo.
