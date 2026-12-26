# Sugerencias de seguimiento después de cada respuesta de Prometeo

## Resumen

Tras cada respuesta completada, el chat web y el chat móvil muestran 2 o 3 chips de seguimiento. La selección es determinista: lee el texto de la respuesta, el trabajo o proyecto activo y los conteos que ya usa el chat al abrir. Pulsar un chip llena el campo para revisar. El chip no envía y no ejecuta PDF ni otra acción.

## Checklist final

- ✅ Chips tras cada respuesta completada en web y móvil
- ✅ Sin chips en el saludo, mientras espera o en error
- ✅ Los chips iniciales siguen solo al abrir
- ✅ Textos ES/EN en catálogos, español por defecto
- ✅ Modo obra agranda los chips de seguimiento
- ✅ Typecheck, tests unitarios y Jest móvil
- ❌ Captura del runtime real: las imágenes son vistas previas estáticas
- ❌ Merge, deploy y activación: fuera de esta sesión

## Evidencia

- `pnpm typecheck` pasó
- `pnpm test:unit`: 2170 pass, 0 fail
- `pnpm --filter @semse/mobile test`: 58 suites, 303 tests
- Vistas previas estáticas (no son el runtime): `/opt/cursor/artifacts/prometeo-follow-up-web-mobile-static.png`, `/opt/cursor/artifacts/prometeo-follow-up-en-static.png`

## Siguientes pasos

Revisión humana del PR borrador. No mergear. Quedan fuera detener/editar/regenerar, adjuntar documentos en móvil y tarjetas de trabajo.
