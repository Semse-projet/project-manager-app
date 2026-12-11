---
id: "prometeo.inline-actions"
title: "Acciones en línea dentro de la respuesta de Prometeo"
domain: "prometeo"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-core"
risk: "high"
code_status: "COMPLETE"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - "apps/api/src/modules/ai-models/chat-actions/inline-actions.ts"
  - "apps/api/src/modules/ai-models/chat-actions/chat-actions.service.ts"
  - "apps/api/src/modules/prometeo/prometeo-tool-registry.ts"
  - "apps/web/lib/prometeo-chat-actions.ts"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "tests/unit/prometeo-inline-actions.test.ts"
related_endpoints:
  - "POST /v1/milestones/:milestoneId/approve"
  - "POST /v1/communications/send"
  - "POST /v1/milestones/:milestoneId/escrow/release"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: Acciones en línea de Prometeo

## Contexto

El dueño pidió botones reales dentro de la respuesta: abrir evidencias, aprobar un hito, subir evidencia y enviar un mensaje al cliente. Liberar un pago no puede ocurrir sin confirmación.

## Reglas

- Navegar se ejecuta al pulsar, solo a una ruta del catálogo que el rol puede abrir.
- Aprobar, enviar y proponer una liberación exigen el permiso del actor en el servidor y un texto de confirmación antes de invocar el Tool Registry.
- `payments.propose_release` sigue con `human_required`. El botón no llama a la liberación por su cuenta.
- Crear un trabajo sigue detrás de `SEMSE_CHAT_ACTIONS_MODE`.

## Fuera de alcance

No se mueve dinero en este cambio. El envío al cliente usa el permiso existente `communications:write`.
