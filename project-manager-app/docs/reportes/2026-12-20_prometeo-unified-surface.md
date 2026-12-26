# Unificar el panel y el Copilot en un solo Prometeo

Fecha: 2026-12-20
Rama: `cursor/unify-prometeo-chat-8a25`
Base: `origin/main` @ `0eb88360`

## Resumen

El layout autenticado montaba `AgentChatPanel` y `PrometeoCopilot` a la vez: dos botones y dos chats con estilos opuestos. Ahora hay un solo Prometeo. El panel completo es la superficie canónica; incorpora la mascota, el contexto, las acciones rápidas y la sugerencia de misión del Copilot, y usa los tokens de tema de la app.

## Qué se unificó

- Un solo montaje en `apps/web/app/(app)/layout.tsx`.
- Un solo botón flotante: la mascota, con `data-testid="prometeo-fab"` y el desplazamiento a la izquierda en Cronos móvil.
- El chat usa `--bg`, `--surface`, `--raised`, `--ink`, `--muted`, `--border` y `--brand`.
- Se conservan adjuntos, cámara, memoria, valoración, copia, PDF, continuar/regenerar, acciones del Tool Registry con confirmación, avisos del tablero y Detalles de admin.

## Qué no se tocó

- Plantillas HTML de las respuestas.
- Fila de botones de acción, revelado, fidelidad PDF/copia y chat móvil nativo.
- `PrometeoCopilot.tsx` queda como reexportación del panel unificado y ya no se monta.

## Checklist final

- ✅ Un solo punto de entrada
- ✅ Tokens de tema
- ✅ Funciones de ambas superficies
- ✅ Textos es/en en el catálogo
- ✅ Tests unitarios de Prometeo y `pnpm test:unit`
- ✅ `pnpm typecheck`
- ✅ Navegador local: un solo FAB, chat claro/oscuro, Memoria legible, textos ES/EN
- ❌ CI del PR: pendiente al abrir el borrador
- ❌ Merge / deploy / activación: fuera de alcance

## Evidencia

- `pnpm typecheck` — OK
- `pnpm test:unit` — 2135 pass, 0 fail
- `pnpm spec:validate:strict` — 0 errores
- `pnpm --filter @semse/web lint` — 0 errores

## Siguientes pasos

Revisión humana del PR borrador. No fusionar desde esta sesión.
