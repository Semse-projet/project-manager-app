# Valoración de respuestas de Prometeo

Fecha: 2026-12-11. PR abierto, sin merge.

## Qué cambió

Cada respuesta tiene pulgar arriba o abajo y un comentario opcional, en web y en PrometeoScreen. Se guarda el prompt, la respuesta, el contexto, el modelo y la fecha. En `/admin/prometeo-feedback` un admin ve las negativas de su tenant.

## Decisión del dueño

Hay que aplicar la migración `20261211160000_prometeo_reply_feedback` al desplegar. La lista exige `ops:dashboard:read`.
