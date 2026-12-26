# Detener, editar y regenerar en el chat de Prometeo

## Resumen

El chat web y el chat móvil pueden detener una respuesta en curso, editar un mensaje propio y regenerar cualquier respuesta completada. Detener cancela la petición, conserva el mensaje del usuario y ofrece reintentar. Editar y regenerar recortan el hilo visible, el historial enviado al API y el historial guardado.

## Checklist final

- ✅ Detener mientras Prometeo escribe, en web y móvil
- ✅ Editar un mensaje propio y reenviar desde ese punto
- ✅ Regenerar en cualquier respuesta completada
- ✅ Historial guardado reescrito solo para el usuario y tenant dueños del hilo
- ✅ Textos ES/EN, español por defecto
- ✅ Dictado sigue llenando el campo y no envía
- ✅ Typecheck, tests unitarios, tests de API y Jest móvil
- ❌ Captura del runtime real: las imágenes son vistas previas estáticas
- ❌ Merge, deploy y activación: fuera de esta sesión

## Evidencia

- `pnpm typecheck` pasó
- `pnpm test:unit`: 2173 pass, 0 fail
- `pnpm --filter @semse/api test:unit`: 4407 pass, 0 fail
- `pnpm --filter @semse/mobile test`: 58 suites, 305 tests
- `pnpm spec:validate:strict`: 0 errores
- Vistas previas estáticas (no son el runtime): `/opt/cursor/artifacts/prometeo-stop-edit-web-mobile-static.png`, `/opt/cursor/artifacts/prometeo-stop-edit-en-static.png`

## Siguientes pasos

Revisión humana del PR borrador. No mergear. Quedan fuera adjuntar documentos en móvil y tarjetas de trabajo.
