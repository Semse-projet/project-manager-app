---
id: "prometeo.proactive-alerts"
title: "Avisos de Prometeo en el tablero, sin abrir el chat solos"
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
  - "packages/shared/src/prometeo-alerts.ts"
  - "apps/web/app/(app)/worker/dashboard/page.tsx"
  - "apps/web/components/ai/agent-chat-panel.tsx"
  - "apps/mobile/src/screens/worker/JobsListScreen.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
related_tests:
  - "tests/unit/prometeo-alerts.test.ts"
related_endpoints: []
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: avisos en el tablero

## Contexto

El tablero del trabajador muestra un aviso si un trabajo vence en 48 horas o si una evidencia sigue pendiente después de 3 días. El clic abre el chat con ese texto en el campo. El chat no se abre solo y el mensaje no se envía solo. En móvil, la lista de trabajos hace lo mismo y Prometeo solo llena el campo.

Esta rama se apoya en la marca de confianza y en el manifiesto.
