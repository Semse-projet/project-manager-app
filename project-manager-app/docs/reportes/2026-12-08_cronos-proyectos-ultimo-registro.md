# Cronos: proyectos, último registro y comparación

## Resumen

Cronos contesta, sin Ollama y sin inventar cifras, las horas por proyecto (hoy, esta semana, este mes, semana pasada y mes pasado), el listado de proyectos de un periodo, el último registro en la hora local del teléfono, y la comparación con la semana o el mes anterior. El resumen de labor añade `byProject`, `byDayProject`, el periodo anterior y `latestEntry`, siempre filtrados por el usuario y el tenant. Sin `tz` el corte anterior no cambia.

## Evidencia

- Tests unitarios del agrupado en domingo por la noche en Chicago, del emparejamiento difuso de nombres y de los datos vacíos.
- El e2e escribe esas preguntas con el chat en 503 y comprueba que no llama a Ollama.
