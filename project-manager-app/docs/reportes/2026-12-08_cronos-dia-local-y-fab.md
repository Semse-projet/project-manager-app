# Cronos: día local y botón de Prometeo

## Resumen

«Hoy», la semana y el mes de Cronos y del resto del Time Tracker usan la zona del dispositivo. El resumen del Labor Engine solo cambia si el cliente manda `tz`; sin ese parámetro sigue el corte anterior. En pantallas angostas, con el compositor de Cronos abierto, el botón flotante de Prometeo pasa a la izquierda para no tapar Enviar.

## Evidencia

- `tests/unit/labor-summary-timezone.test.ts` y el caso de medianoche en `tests/unit/cronos-conversation.test.ts`.
- El e2e de Cronos comprueba que, a 390 px, el botón de Prometeo queda a la izquierda y no intersecta Enviar.

## Siguientes pasos

- La pregunta libre sigue dependiendo de Ollama en el servidor.
