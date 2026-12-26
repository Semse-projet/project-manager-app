# Análisis: detener, editar y regenerar

- El spec pide Detener mientras Prometeo escribe, Editar un mensaje propio y Regenerar cualquier respuesta completada.
- El recorte del hilo vive en el cliente. El API reescribe el historial guardado solo si el hilo es del usuario y del tenant.
- Continuar sigue solo cuando la respuesta quedó incompleta. Regenerar deja de depender de ese corte.
- El dictado sigue llenando el campo. Los chips de seguimiento siguen llenando el campo. Las acciones mutables siguen pidiendo confirmación.
- Quedan fuera adjuntar documentos en móvil y tarjetas de trabajo.
