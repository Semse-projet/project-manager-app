---
id: "prometeo.technical-drawing-reading"
title: "Lectura de planos y documentos técnicos en Prometeo"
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
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - "packages/shared/src/technical-drawing-reader.ts"
  - "apps/api/src/modules/ai-models/technical-drawing/technical-drawing-chat.service.ts"
  - "apps/api/src/modules/prometeo/prometeo-tool-registry.ts"
  - "packages/shared/src/prometeo-capabilities.ts"
related_tests:
  - "tests/unit/technical-drawing-reader.test.ts"
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
  - "POST /v1/prometeo/tools/invoke"
  - "POST /v1/prometeo/tools/invocations/:id/approve"
related_events: []
related_agents:
  - "prometeo"
last_verified: "2026-12-12"
---

# Spec: Lectura de planos y documentos técnicos

## Contexto

Cuando el chat recibe un JPG, un PNG o un PDF, Prometeo identifica el tipo de documento y, si hay texto extraíble, arma circuitos, materiales, observaciones de código y un presupuesto base en formato SEMSE. No inventa medidas ni cargas: lo que no está en el archivo queda como `[VERIFICAR CON CLIENTE]` (o `[VERIFY WITH CLIENT]` si la respuesta es en inglés). Guardar ese presupuesto en el trabajo no ocurre solo: el registro de herramientas pide confirmación.

Reutiliza el adjunto del chat, el parser de PDF, la plantilla HTML de Prometeo, el catálogo eléctrico estático, la fórmula de costo SEMSE y el manifiesto de capacidades. El servicio de visión sigue contando líneas de un plano; ese conteo no es una medida.

## Resultado

La respuesta trae tabla de circuitos, materiales, observaciones de código y la jurisdicción (estado y condado si se conocen; si hay trabajo activo, manda su ubicación). El código citado es la tabla estática NEC 2023 más una nota estatal fija, no una consulta al AHJ.
