# PDF de Prometeo: acentos, estructura y marca

Fecha: 2026-12-12. Rama `cursor/prometeo-pdf-export-d362`. Sin merge y sin deploy.

## Resumen

El exportado de Prometeo (PR #1292) escribía bytes Latin-1 en Helvetica **sin** `/Encoding /WinAnsiEncoding`. El visor usa entonces StandardEncoding y corrompe el español: é→Ø, á→Æ, ú→œ, ó e í desaparecen, ñ→æ. Los emoji (código > 255) se sustituían por `?`. `plainPrometeoText` además quitaba todas las etiquetas y el generador cortaba a 36 líneas de una sola página.

El mismo `buildPrometeoPdf` ahora declara WinAnsi en Helvetica, Helvetica-Bold, Helvetica-Oblique y Courier; quita los caracteres que no entran en WinAnsi (emoji incluidos) sin dejar `?`; y pagina HTML o Markdown con títulos, tablas, listas, bloques `pre` y avisos `[VERIFICAR CON CLIENTE]`. La cabecera lleva la marca SEMSE (azul `#1e3a8a` y acento `#c2410c`), el título y los metadatos disponibles. El pie lleva «Página N de M» y la nota de confidencialidad, en español por defecto y en inglés si `language` es `en`.

## Checklist final

- La fuente del PDF declara `/Encoding /WinAnsiEncoding`.
- `pdftotext` recupera `gestión, aquí, ¿Qué?, año, menú`.
- Un emoji 👍 no deja `?`.
- Tabla, lista, `pre` y aviso se leen como bloques, no como un párrafo corrido.
- La conversación distingue Tú/You y Prometeo, con hora, y pasa de página.
- Web y móvil dejan de aplanar el texto antes de generar el PDF.

## Evidencia

```bash
node --experimental-strip-types --test tests/unit/prometeo-pdf.test.ts
# tests 6, pass 6, fail 0

pdftotext -layout reply.pdf -
# Gestión, aquí, ¿Qué?, año, menú
# Página 1 de 1

pdfinfo reply.pdf
# Pages: 1, Page size: 612 x 792 pts, Suspects: no
```

## Límites

- Helvetica no dibuja emoji ni caracteres fuera de Windows-1252. Se omiten.
- La hora es UTC, indicada en el texto.
- El chat web no tiene el nombre visible de la cuenta cargado; la fila Usuario aparece solo si el llamador pasa `userName`. Proyecto y trabajo salen del contexto operativo cuando existen.
- Las columnas de una tabla se reparten el ancho de la página y el texto hace wrap. No hay página horizontal.
- Tope de 40 páginas. Si se pasa, se agrega una línea de corte.
- El PDF no es etiquetado (sin árbol de estructura para lector de pantalla). La extracción de texto sí funciona.

## Siguientes pasos

- Si hace falta emoji o CJK, embeber una fuente Unicode. Eso ya no cabe en las 14 fuentes estándar.
- Pasar el nombre de la cuenta al exportar cuando el perfil esté en el cliente, sin un request nuevo solo para el PDF.
