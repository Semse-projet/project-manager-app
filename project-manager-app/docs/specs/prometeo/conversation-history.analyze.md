# Análisis: historial de conversaciones guardadas

## Consistencia

- El spec pide persistencia por usuario y tenant; el plan usa `PrometeoConversation` con esos dos campos en cada consulta.
- La memoria de cuenta sigue aparte: borrar un recuerdo no borra conversaciones, y borrar una conversación no borra recuerdos.
- El chat conserva `threadId` e `history`. El servidor solo hidrata cuando el cliente reanuda sin historial.
- Web y móvil usan los mismos endpoints, con BFF en web.

## Gaps

- No hay backfill: los chats anteriores nunca se guardaron en servidor.
- La retención de 90 días de `operations.md` no se automatiza en esta entrega.
- Un fallo de persistencia no debe tumbar el chat; el historial puede quedar incompleto en ese caso.

## Constitución

- Spec aprobado por elección del propietario antes de código.
- RBAC y tenant en backend.
- Sin pagos ni producción.
