# Chat móvil nativo de Prometeo

## Resumen

PrometeoScreen pasó a ser un chat: transcripción arriba, compositor fijo abajo, burbujas, `threadId` e historial, catálogo ES/EN, menú «Copiar como…» y tablas HTML. El contrato sigue siendo `POST /v1/ai-models/prometeo/chat`.

## Checklist final

- ✅ Layout de chat con burbujas y compositor abajo
- ✅ Historial y threadId en cada turno siguiente
- ✅ Valoración y acciones en cada respuesta
- ✅ Dictado, memoria, PDF, picker, continuación y confirmación de acciones
- ✅ Adjuntos de cámara y galería con el presign existente
- ✅ Tests unitarios, typecheck y Jest móvil
- ❌ Captura nativa en dispositivo: hace falta un build de la app
- ❌ Selector de PDF/Office: `expo-document-picker` no está en la app

## Evidencia

- `pnpm typecheck` pasó
- `pnpm test:unit`: 2158 pass, 0 fail
- `pnpm --filter @semse/mobile test`: 56 suites, 293 tests
- Vista previa estática: `/opt/cursor/artifacts/prometeo-mobile-chat-dark.png` y `prometeo-mobile-chat-light.png`

## Siguientes pasos

Revisión humana del PR borrador. Merge, deploy y un build nativo quedan fuera de esta sesión.
