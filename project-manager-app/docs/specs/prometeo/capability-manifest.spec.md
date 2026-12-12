---
id: "prometeo.capability-manifest"
title: "Manifiesto de capacidades activas de Prometeo"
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
  - "packages/shared/src/prometeo-capabilities.ts"
  - "apps/api/src/modules/ai-models/context/operational-context.service.ts"
  - "apps/api/src/modules/ai-models/orchestrator/prometeo-orchestrator.service.ts"
related_tests:
  - "tests/unit/prometeo-capabilities.test.ts"
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: Manifiesto de capacidades

## Contexto

Prometeo tiene una sola lista de lo que el chat ya sabe hacer: acciones en línea, valoración, memoria, chips, cartera, tablas adaptadas y dictado. Una versión compacta entra al system prompt y al contexto operativo, con la instrucción de no describir esas funciones como ausentes. Cada función nueva se agrega a esa lista en el mismo cambio.

Esta rama se apoya en #1286 porque el dictado todavía no está en main y el manifiesto tiene que nombrarlo como capacidad real.
