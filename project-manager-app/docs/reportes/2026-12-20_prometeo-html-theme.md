# Plantillas HTML de Prometeo según el tema

Fecha: 2026-12-20
Rama: `cursor/prometeo-html-theme-1378`
Base: `cursor/unify-prometeo-chat-8a25` @ `0b348ca1`

## Resumen

Las respuestas HTML de Prometeo se pintaban con Arial y colores de fondo claro. En el chat unificado, que ya sigue el tema de la app, eso dejaba texto oscuro, tablas claras y callouts fijos. El render web ahora mapea esos estilos a los tokens del tema. El HTML de la API, el PDF y la copia para email/WhatsApp no cambian.

## Qué cambió

- `AssistantReply` mapea colores y fuente al pintar el árbol React.
- CSS acotado a `.prometeo-reply` para secciones, tablas, listas, encabezados, `<pre>` y avisos `[VERIFICAR CON CLIENTE]` / `[VERIFY WITH CLIENT]`.
- `PROMETEO_HTML_STYLES`, PDF y copia conservan el estilo claro de producto.

## Qué no se tocó

- Fila de botones de acción, revelado, fidelidad PDF/copia y chat móvil nativo.

## Checklist final

- ✅ Mapeo solo al render web
- ✅ HTML de API intacto
- ✅ PDF y copia intactos
- ✅ Tests unitarios y typecheck
- ✅ Capturas claro/oscuro
- ❌ CI del PR: pendiente al abrir el borrador
- ❌ Merge / deploy / activación: fuera de alcance

## Evidencia

- `pnpm typecheck` — OK
- `pnpm test:unit` — 2140 pass, 0 fail
- `pnpm spec:validate:strict` — 0 errores
- `pnpm --filter @semse/web lint` — 0 errores
- Capturas: `/opt/cursor/artifacts/prometeo-html-reply-light.png`, `/opt/cursor/artifacts/prometeo-html-reply-dark.png`

## Siguientes pasos

Revisión humana del PR borrador. No fusionar desde esta sesión.
