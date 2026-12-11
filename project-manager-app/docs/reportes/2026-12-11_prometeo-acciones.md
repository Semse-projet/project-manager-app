# Acciones en línea de Prometeo

Fecha: 2026-12-11. PR abierto, sin merge y sin activar.

## Qué cambió

La respuesta puede traer botones: abrir evidencias, subir evidencia, aprobar un hito, enviar un mensaje al cliente y proponer una liberación. Los tres últimos piden confirmación y pasan por el registro de herramientas. Sin el permiso, el botón no aparece.

## Decisión del dueño

Enviar un mensaje usa `communications:write`, que hoy tiene el rol de operaciones. Si un cliente o un profesional debe ver ese botón, hay que ampliar el permiso. Liberar dinero sigue exigiendo la aprobación humana que ya existía.
