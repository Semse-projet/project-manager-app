# Modo obra en el chat móvil de Prometeo

## Resumen

El chat nativo de Prometeo tiene un interruptor «Modo obra» / «Field mode». Al activarlo, los toques del compositor, envío, micrófono, cámara, archivo, acciones e historial miden al menos 48 dp, el texto crece sin apagar el escalado del sistema, el contraste sube en claro y oscuro, la cámara queda como acción principal y la preferencia se guarda en el dispositivo.

## Checklist final

- ✅ Interruptor bilingüe, español por defecto
- ✅ Toques ≥ 48 dp y cámara principal de un toque
- ✅ Texto más grande y paleta de alto contraste AA
- ✅ Preferencia local en AsyncStorage
- ✅ Historial, dictado, adjuntos, PDF y confirmaciones se conservan
- ✅ Typecheck, tests unitarios y Jest móvil
- ❌ Captura nativa en dispositivo: hace falta un build de la app
- ❌ Merge, deploy y activación: fuera de esta sesión

## Evidencia

- `pnpm typecheck` pasó
- `pnpm test:unit`: 2166 pass, 0 fail
- `pnpm --filter @semse/mobile test`: 58 suites, 300 tests
- Vistas previas estáticas (no son el runtime nativo): `/opt/cursor/artifacts/prometeo-field-mode-off-light.png`, `/opt/cursor/artifacts/prometeo-field-mode-on-light.png`, `/opt/cursor/artifacts/prometeo-field-mode-off-dark.png`, `/opt/cursor/artifacts/prometeo-field-mode-on-dark.png`

## Siguientes pasos

Revisión humana del PR borrador. No mergear. Las otras mejoras pedidas (sugerencias, detener/editar, documentos, tarjetas de trabajo) quedan fuera.
