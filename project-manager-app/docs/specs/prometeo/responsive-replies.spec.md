---
id: "prometeo.responsive-replies"
title: "Respuestas de Prometeo legibles en móvil"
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
  - "apps/web/app/components/prometeo/AssistantReply.tsx"
  - "apps/mobile/src/screens/worker/PrometeoScreen.tsx"
  - "apps/api/src/modules/ai-models/ai-models.controller.ts"
related_tests:
  - "tests/unit/prometeo-responsive.test.ts"
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: Respuestas de Prometeo en móvil

## Contexto

Las tablas de una respuesta se apilan en tarjetas cuando el ancho es menor de 480px, en la web y en el WebView móvil. El CSS vive en la cáscara de la página. El HTML del modelo sigue sin etiquetas style.

El chat envía `deviceType` (`mobile` o `desktop`). En móvil el contexto pide formatos compactos.
