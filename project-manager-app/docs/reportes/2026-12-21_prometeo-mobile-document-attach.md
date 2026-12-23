# Adjuntar PDF, planos y Office en el chat móvil de Prometeo

## Resumen

El chat nativo de Prometeo puede elegir PDF, planos, imágenes y documentos de Office con `expo-document-picker`. La validación es la misma que en la web: tipos permitidos, 6 archivos, 25 MB por archivo y 50 MB por turno. Los adjuntos se suben por el presign existente y llegan al API con `name`, `mimeType`, `fileId` y `type`. La lectura de planos sigue sin inventar medidas: el dato ausente queda `[VERIFICAR CON CLIENTE]` / `[VERIFY WITH CLIENT]`.

Hace falta un build nuevo de la app porque se agregó un módulo nativo.

## Checklist final

- ✅ Selector de documentos en el chat móvil
- ✅ Validación compartida con la web
- ✅ Chips con nombre, tipo y quitar, junto a las fotos
- ✅ Presign y envelope del chat iguales a la web
- ✅ Textos ES/EN, español por defecto
- ✅ Modo obra agranda el botón y los chips
- ✅ Typecheck, tests unitarios, tests de API y Jest móvil
- ❌ Build nativo en un dispositivo: no ejecutado en esta sesión
- ❌ Merge, deploy y activación: fuera de esta sesión

## Evidencia

- `pnpm typecheck` pasó
- `pnpm test:unit`: 2177 pass, 0 fail
- `pnpm --filter @semse/api test:unit`: 4407 pass, 0 fail
- `pnpm --filter @semse/mobile test`: 58 suites, 307 tests
- `pnpm spec:validate:strict`: 0 errores
- `pnpm lint` pasó

## Limitaciones

- El parser de documentos no extrae hojas de cálculo; el xlsx llega al chat como en la web.
- La lectura de planos sigue limitada a JPG, PNG y PDF.
- Un binario viejo de la app no incluye `expo-document-picker`.

## Siguientes pasos

Revisión humana del PR borrador. No mergear. Quedan fuera las tarjetas de trabajo.
