# Memoria de Prometeo por usuario

Fecha: 2026-12-11. Estado: PR abierto, sin merge y sin activar en producción.

## Qué cambió

Prometeo guarda hechos explícitos (recuerda que, cliente que paga tarde, disputa) en `PrometeoUserMemory`. Cada fila exige tenant y usuario. El chat añade un resumen corto al contexto. En web y en la pantalla móvil se pueden ver y borrar.

## Por qué no se reutilizó AgentMemory

`AgentMemory` no tiene usuario y `listByProject` no filtra por persona. Guardar ahí un hecho privado lo vería otro usuario del mismo proyecto.

## Pendiente del dueño

Aplicar la migración al desplegar. Revisar el PR y fusionarlo. No está activo en producción.
