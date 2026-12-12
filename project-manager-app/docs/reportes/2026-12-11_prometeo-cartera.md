# Cartera de Prometeo sin proyecto activo

Fecha: 2026-12-11. PR abierto, sin merge.

## Qué cambió

Sin proyecto activo, el contexto que lee Prometeo incluye hasta 8 trabajos del usuario: id, nombre, estado, monto y vencimiento, ordenados por urgencia y recortados a 1200 caracteres. Con un proyecto activo esa lista no se agrega.

## Decisión del dueño

La lista sale de los 30 trabajos más recientes del alcance, no de todo el historial. Si hace falta la cartera completa, hay que ampliar ese tope a sabiendas del costo en tokens. No hay migración. Hace falta el merge y el deploy.
