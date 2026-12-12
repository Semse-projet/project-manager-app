# Lectura de planos y documentos técnicos en Prometeo

## Resumen

Prometeo identifica un JPG, PNG o PDF con texto y responde con circuitos, materiales, observaciones de código y un presupuesto base SEMSE. No inventa medidas ni cargas. Guardar el presupuesto en el trabajo pasa por el registro de herramientas y pide confirmación.

## Checklist final

- ✅ Lector determinista y HTML de la plantilla existente
- ✅ Chat, manifiesto y tool `jobs.save_drawing_budget`
- ✅ Tests unitarios y `pnpm spec:validate:strict`
- ❌ No se fusionó ni se desplegó

## Evidencia

- `node --experimental-strip-types --test tests/unit/technical-drawing-reader.test.ts tests/unit/prometeo-capabilities.test.ts` en verde
- `pnpm spec:validate:strict`: 0 errores

## Siguientes pasos

- El OCR de imágenes y de PDF escaneados sigue fuera: sin texto extraíble, Prometeo pregunta y no calcula.
- La tabla de código es NEC 2023 estática, más notas fijas de CA, FL, TX y NY. No consulta al AHJ.
- El botón de guardar solo aparece si hay un trabajo activo, el presupuesto está completo y el actor tiene `projects:financials:write`.
