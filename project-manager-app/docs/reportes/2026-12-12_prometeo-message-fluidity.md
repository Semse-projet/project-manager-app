# 2026-12-12 — Fluidez e interoperabilidad de los mensajes de Prometeo

## Resumen

El chat de Prometeo esperaba el JSON completo de `POST /v1/ai-models/prometeo/chat` y pintaba la respuesta de un golpe. Web (árbol React o MarkdownLite) y móvil (WebView de 560px o texto crudo) no compartían un formato de copia. No había acciones por mensaje para texto plano, Markdown, WhatsApp o email. El scroll del copiloto de proyecto hacía `scrollIntoView` en cada cambio y perseguía a quien subía a leer.

Se añadió un formato canónico en `@semse/shared` (`prometeo-message`) y se conectó a las superficies que ya pintan la respuesta. Continuar y regenerar siguen siendo los de la respuesta cortada. El generador de PDF no se modificó: ahora recibe el texto plano de ese formato.

## Checklist final

- ✅ Un solo formato: texto, Markdown, WhatsApp (sin tablas, `*negrita*`) y HTML de email, con acentos y emoji.
- ✅ Enlaces http(s) y rutas de trabajo (`/jobs/:id`) clicables. `javascript:` se descarta.
- ✅ Bloques `<pre>` y de código con copia de un clic.
- ✅ Burbuja de “Escribiendo…” en cuanto se envía, y revelado por tramos que cierra tablas y bloques de código a medias.
- ✅ El autoscroll se detiene si el usuario se aleja más de 72px del final.
- ✅ Un fallo de red conserva el mensaje del usuario y ofrece Continuar / Regenerar.
- ✅ Avisos proactivos siguen abriendo el chat solo con un clic. Las acciones que mutan siguen pidiendo confirmación.
- ✅ Textos de la UI en es/en, español por defecto.
- ❌ El modelo no emite tokens por SSE. El revelado es del cuerpo ya recibido.
- ❌ El PDF sigue aplanando espacios y sustituye los emoji por `?`. Eso vive en el generador, que no se tocó.

## Evidencia

```bash
node --experimental-strip-types --test \
  tests/unit/prometeo-message.test.ts \
  tests/unit/prometeo-html.test.ts \
  tests/unit/prometeo-continuation.test.ts \
  tests/unit/prometeo-pdf.test.ts \
  tests/unit/markdown-lite.test.ts
```

23 pruebas, 0 fallos. No se levantó el stack web ni un emulador móvil: la captura compara el HTML crudo con el email/WhatsApp que produce el formato nuevo.

## Siguientes pasos

- Si el gateway llega a streamear tokens, alimentar `streamingPresent` con esos trozos en lugar del cuerpo completo.
- El PDF debería conservar saltos de línea y emoji; lo está rehaciendo otro PR.
- La copia en móvil abre la hoja de compartir del sistema (Copiar, WhatsApp, Mail). Hace falta un build nuevo de la app para verlo. No se agregó un módulo nativo de portapapeles.
