# Tablas de Prometeo en móvil

Fecha: 2026-12-11. PR abierto, sin merge.

## Qué cambió

Bajo 480px cada fila de una tabla se muestra como tarjeta, en la web y en el WebView. El chat manda `deviceType` y, si es móvil, el contexto pide listas cortas.

## Decisión del dueño

Ninguna para activar esto: no hay migración ni flag. Hace falta el merge y el deploy.
