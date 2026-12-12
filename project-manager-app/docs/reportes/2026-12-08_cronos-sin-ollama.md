# Cronos responde preguntas escritas sin Ollama

## Resumen

Las preguntas cortas de horas (hoy, ayer, esta semana, este mes, timer, y las que piden un proyecto o el último registro) se contestan con los datos del tracker. No llaman al modelo y no inventan cifras. Si la pregunta es abierta y Ollama no responde, o tarda más de 12 segundos, Cronos lo dice y señala las preguntas rápidas.

El chat sigue forzando `privacyLevel: local_only`. No se manda el historial de horas a un modelo externo.

## Evidencia

- `tests/unit/cronos-conversation.test.ts` cubre español e inglés, y que un total por proyecto no aparece.
- El e2e escribe preguntas con la ruta de chat en 503 y comprueba que las de horas no la usan.

## Siguientes pasos

- Un modelo en la nube para preguntas abiertas requeriría aprobación de Samuel: las horas no deben salir del servidor.
