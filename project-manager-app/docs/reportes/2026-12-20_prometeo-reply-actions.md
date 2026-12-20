# Fila única de acciones en las respuestas de Prometeo

Fecha: 2026-12-20
Rama: `cursor/prometeo-reply-actions-1a35`
Base: `cursor/prometeo-html-theme-1378` @ `9c5604d5`

## Resumen

Bajo cada respuesta del chat unificado se apilaban cuatro botones de copia, insignias, valoración, PDF, Continuar/Regenerar y acciones de chat. El saludo inicial también recibía copia y PDF. Ahora hay una fila discreta con el menú **Copiar como…**, PDF y valoración, visible cuando la respuesta termina. El saludo no lleva esas acciones. Continuar, Sí continuemos y Aplicar usan el tema de la app.

## Qué cambió

- Menú único de copia: texto, Markdown, WhatsApp y email.
- Fila de iconos con PDF y Útil / No útil, con etiquetas aria y teclado.
- Las acciones, insignias y botones de chat esperan al final del revelado; se reserva el hueco de la fila.
- El mensaje `welcome` no muestra copia, PDF ni valoración.
- El menú de copia se despliega en línea debajo de la fila de acciones, sin tapar el texto de la respuesta.
- Botones sin estilo de Continuar, recap y preferencias usan `--brand-fill` y `--raised`.
- Las acciones mutantes siguen pidiendo confirmación y pasan por el Tool Registry.

## Qué no se tocó

- Parpadeo del revelado / streaming, fidelidad PDF/copia y chat móvil nativo.

## Checklist final

- ✅ Fila única de acciones
- ✅ Menú Copiar como… / Copy as…
- ✅ Saludo sin copia, PDF ni valoración
- ✅ Acciones juntas al terminar la respuesta
- ✅ Botones con tema
- ✅ Tests unitarios y typecheck
- ❌ CI del PR: pendiente al abrir el borrador
- ❌ Merge / deploy / activación: fuera de alcance

## Evidencia

- `pnpm typecheck` — OK
- `pnpm test:unit` — 2146 pass, 0 fail
- `pnpm quality:i18n` — 0 errores
- `pnpm --filter @semse/web lint` — 0 errores
- Capturas: `/opt/cursor/artifacts/prometeo-reply-actions-welcome.png`, `prometeo-reply-actions-row.png`, `prometeo-reply-actions-copy-menu-fixed.png`, `prometeo-reply-actions-en.png`, `prometeo-reply-actions-light.png`, `prometeo-reply-actions-confirm.png`

## Siguientes pasos

Revisión humana del PR borrador. No fusionar desde esta sesión.
