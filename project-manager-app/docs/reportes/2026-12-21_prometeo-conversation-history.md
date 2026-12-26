# Historial de conversaciones guardadas de Prometeo

## Resumen

Prometeo guarda cada conversación en el servidor por usuario y tenant. El chat web unificado y el chat móvil pueden listar, buscar, reanudar, renombrar y borrar con confirmación. La memoria de cuenta sigue aparte.

## Checklist final

- ✅ Tabla `PrometeoConversation` y migración aditiva
- ✅ Endpoints de listar, abrir, renombrar y borrar, siempre con `tenantId` + `userId`
- ✅ El chat persiste cada turno y reanuda la conversación más reciente
- ✅ Panel de historial en web y móvil, ES/EN
- ✅ Typecheck, tests unitarios, Jest móvil y migración local
- ❌ Captura nativa en dispositivo: hace falta un build de la app
- ❌ Merge, deploy y activación: fuera de esta sesión

## Evidencia

- `pnpm typecheck` pasó
- `pnpm test:unit`: 2164 pass, 0 fail
- `pnpm --filter @semse/api test:unit`: 4407 pass, 0 fail
- `pnpm --filter @semse/mobile test`: 56 suites, 293 tests
- Migración `20261221190000_prometeo_conversation_history` aplicada en Postgres local
- API local: el admin ve su conversación; el profesional del mismo tenant recibe lista vacía y 404 al pedir el hilo ajeno
- Capturas web reales: `/opt/cursor/artifacts/real-1-history-list.png`, `/opt/cursor/artifacts/real-3-resumed-transcript-history-collapsed.png`
- Video: `/opt/cursor/artifacts/real-prometeo-history-resume-flow.webm`

## Siguientes pasos

Revisión humana del PR borrador. No mergear. La purga a 90 días queda pendiente como retención operativa.
