# 2026-12-20 — PDF, copia enriquecida y textos bilingües de Prometeo

## Resumen

El PDF se armaba con el texto `plain`, que aplana las tablas a líneas «Encabezado: valor». Las horas salían en UTC, el nombre de la cuenta no se enviaba y el archivo se llamaba siempre `prometeo.pdf` o `prometeo-reporte.pdf`. «Copiar para email» ponía el HTML como texto plano. El saludo, las sugerencias de agentes y el distintivo DEMO seguían fijos en español.

Ahora el PDF recibe el cuerpo original, pinta tablas reales, usa la zona horaria del dispositivo etiquetada (UTC si no hay zona válida), incluye el nombre visible de la cuenta cuando existe y descarga `prometeo-AAAA-MM-DD.pdf`, con proyecto o trabajo si hay nombre. La copia de email usa `ClipboardItem` con `text/html` y `text/plain`. Los textos de UI del chat web salen del catálogo ES/EN.

## Checklist final

- ✅ Tablas reales en el PDF, con el diseño de marca ya existente
- ✅ Hora local etiquetada; UTC etiquetado si no hay zona
- ✅ Nombre de cuenta en la portada cuando está disponible
- ✅ Nombre de archivo con fecha y proyecto/trabajo
- ✅ Copia enriquecida para email
- ✅ Textos de UI bilingües, español por defecto
- ✅ Chat móvil nativo sin rediseño; solo PDF, archivo y copia de email
- ❌ Merge, deploy y activación: fuera de esta sesión

## Evidencia

```bash
pnpm typecheck
pnpm test:unit
pnpm spec:validate:strict
pnpm quality:i18n
pnpm --filter @semse/web lint
```

- Typecheck OK
- `pnpm test:unit` — 2154 pass, 0 fail
- Spec strict — 0 errores
- i18n — 0 errores
- PDF de muestra: `/opt/cursor/artifacts/prometeo-casa-norte-2026-12-20.pdf`

## Siguientes pasos

- Revisión humana del PR borrador. No fusionar desde esta sesión.
