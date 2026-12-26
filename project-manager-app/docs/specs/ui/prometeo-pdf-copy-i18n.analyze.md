# Análisis: PDF, copia enriquecida y textos bilingües de Prometeo

- Spec, plan y tasks coinciden: tablas reales en el PDF, hora local etiquetada, nombre de cuenta, archivo con fecha, copia HTML+texto y catálogo ES/EN.
- Constitución: no toca pagos, tenant ni Prisma.
- Fuera de alcance explícito: rediseño del chat móvil nativo, streaming SSE, merge y deploy.
- Gap inicial revalidado en `cursor/prometeo-smooth-reply-89af`: web y móvil pasan `plain` al PDF; `formatStamp` usa UTC; `pdfContext` no envía `userName`; el archivo se llama `prometeo.pdf` / `prometeo-reporte.pdf`; `writePrometeoClipboard` usa `writeText`; el saludo, las sugerencias de agentes y DEMO siguen fijos aunque varias claves del catálogo ya existen.
- El generador PDF de #1299 ya pinta tablas si recibe HTML o Markdown; el arreglo es dejar de aplanar el cuerpo antes de exportar.
