# Análisis: adjuntar documentos en el móvil

- El spec pide elegir PDF, planos y Office en el chat móvil con la misma validación que la web.
- La validación pasa a `@semse/shared/prometeo-attachments` para que web y móvil compartan tipos, tamaños y conteos.
- El envelope del chat no cambia: `name`, `mimeType`, `fileId` y `type` bastan para que la lectura de planos reconozca JPG, PNG y PDF.
- La lectura de planos no inventa medidas; el dato ausente sigue `[VERIFICAR CON CLIENTE]` / `[VERIFY WITH CLIENT]`.
- El dictado sigue llenando el campo. Los chips de seguimiento siguen llenando el campo. Las acciones mutables siguen pidiendo confirmación.
- Quedan fuera las tarjetas de trabajo.
