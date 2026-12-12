---
id: "prometeo.portfolio-summary"
title: "Resumen de cartera de Prometeo sin proyecto activo"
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
  - "apps/api/src/modules/ai-models/context/portfolio-summary.ts"
  - "apps/api/src/modules/ai-models/context/operational-context.service.ts"
related_tests:
  - "tests/unit/prometeo-portfolio.test.ts"
related_endpoints:
  - "GET /v1/ai-models/operational-context"
  - "POST /v1/ai-models/prometeo/chat"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-11"
---

# Spec: Cartera sin proyecto activo

## Contexto

Si no hay un proyecto activo, el contexto operativo incluye una lista compacta de trabajos visibles: id, nombre, estado, monto y próximo vencimiento. El orden es vencido, urgencia y fecha. El texto cabe en 1200 caracteres y lista como máximo 8 trabajos, tomados de los 30 más recientes del alcance del usuario. Con un proyecto activo esa lista no se agrega. El alcance sigue siendo el del usuario y su tenant.
