# Plan: Lectura de planos y documentos técnicos

El lector vive en `packages/shared` y no llama al modelo. El chat, antes del LLM, extrae el texto del PDF con `DocumentParserService` y pasa la ubicación del trabajo. Las imágenes sin texto no generan circuitos. El guardado es la tool `jobs.save_drawing_budget`, con `approvalPolicy: confirm`, y solo escribe `budgetMin`/`budgetMax` si el total recomputado con `buildCostSummary` coincide.
