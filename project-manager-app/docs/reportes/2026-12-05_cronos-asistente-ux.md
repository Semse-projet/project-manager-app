# Cronos en el Time Tracker: conversación más usable

## Resumen

La pestaña Asistente de `/worker/tracker` sigue siendo Cronos, dentro de los seis tabs existentes. El cambio es de uso, no un segundo tracker.

Las preguntas rápidas («¿Cuánto llevo hoy?», «Resumen de la semana», «Resumen del mes», timer activo) se responden al momento con las cifras que ya muestra el tracker: registros cerrados, timer en curso y horas pendientes de sincronizar en el teléfono. Esas respuestas no llaman al modelo y no inician, pausan ni editan nada. Una pregunta libre sigue yendo a `POST /v1/labor/chat`, que solo lee horas del usuario de la sesión y ahora pide español o inglés según la preferencia. Si el asistente del servidor no contesta, el mensaje queda y hay un botón Reintentar.

El historial dejó de guardarse en una clave compartida del navegador. Queda atado al usuario y se borra al salir, para que un teléfono compartido no muestre el chat de otra cuenta.

## Checklist final

- Seis tabs intactos; no hay una pantalla nueva de tracker.
- Cronos no muta timers ni registros desde el chat.
- Copia en español e inglés (`cronos.*` en `language-context.tsx`).
- Estados de bienvenida, escritura, error con reintento y respuesta directa del tracker.
- Enter envía; Mayús+Enter hace un salto de línea. El campo usa 16px para no hacer zoom en el teléfono.
- Tests unitarios de las cifras, el formato, el aislamiento del historial y el servicio de chat.
- Spec de Playwright `tests/e2e-semse/worker-tracker-cronos.spec.ts`.

## Evidencia

- `node --experimental-strip-types --test tests/unit/cronos-conversation.test.ts` — 8/8.
- `node --experimental-strip-types --test apps/api/test/labor-chat.service.test.ts` — 7/7, tras `pnpm build:packages`, `pnpm db:generate` y `pnpm --filter @semse/api build`.
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3001 pnpm exec playwright test -c playwright.semse.config.ts tests/e2e-semse/worker-tracker-cronos.spec.ts` — 2/2. El web local corrió con `SEMSE_ALLOW_DEV_SESSION=true` y sin API de labor; las preguntas rápidas igual respondieron y la pregunta libre se simuló.
- Capturas de la pestaña antes y después, escritorio y ancho de teléfono, en el PR.

## SDD

No se abrió un spec nuevo. Cronos y el chat de solo lectura ya existían (`labor-chat.service.ts`, pestaña Asistente). Esto evoluciona esa superficie, como pide el inventario del 2026-10-15. No hay migración, evento nuevo ni cambio de permisos: el endpoint sigue exigiendo `field-ops:read` y el actor sale de la sesión, no del cuerpo del mensaje.

## Siguientes pasos

- «Hoy» usa la misma clave de día UTC que el resumen del Labor Engine. Cerca de la medianoche local puede no coincidir con el día del teléfono. Conviene alinear resumen y Cronos al día local en un cambio aparte.
- El widget flotante de Prometeo tapa la esquina inferior derecha en pantallas angostas y puede cubrir el botón de enviar.
- La pregunta libre sigue dependiendo de Ollama en el servidor. Los botones rápidos no.
