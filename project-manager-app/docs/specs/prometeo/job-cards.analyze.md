# Análisis: tarjetas de obra en la respuesta de Prometeo

- El spec pide tarjetas solo cuando la respuesta es un presupuesto, un cronograma, evidencias pendientes o una lista de trabajos.
- La detección usa el HTML o Markdown ya renderizado y los `executionResults` o `proposedActions` que el chat ya devuelve. No hay endpoint nuevo.
- Una tabla de notas o un despiece de materiales no se convierte en tarjeta. Una respuesta que solo menciona evidencias pendientes tampoco.
- Abrir el trabajo navega. PDF y WhatsApp no mutan. Aprobar, enviar, proponer liberación y guardar presupuesto piden confirmación y usan el Tool Registry.
- Los ids y las cifras salen de la respuesta o de una coincidencia única de título. Lo ausente queda `[VERIFICAR CON CLIENTE]` / `[VERIFY WITH CLIENT]`.
- La tabla, el tema, la fila de acciones y los chips de seguimiento siguen. En móvil el modo obra agranda los botones.
- Quedan fuera merge, deploy y activación.
