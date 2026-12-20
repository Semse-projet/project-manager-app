# 2026-12-20 — Aparición suave de las respuestas de Prometeo

## Resumen

El chat web esperaba el JSON completo de `POST /v1/ai-models/prometeo/chat` y, al recibirlo, recortaba el cuerpo ya entero a 48–180 caracteres por fotograma. Eso se veía como un parpadeo después de «Escribiendo…». El visor además hacía scroll en cada fotograma.

Se eligió no streamear tokens en este corte. El envelope se arma después del texto completo, los proveedores no emiten stream, `presentPrometeoReply` sanea el documento entero y el móvil espera el mismo POST JSON. El chat ahora conserva «Escribiendo…» / «Writing…», pinta la respuesta completa y la hace entrar con un fundido/deslizamiento de 180 ms. Con `prefers-reduced-motion` aparece sin animación. El autoscroll sigue el final y se detiene si la persona sube a leer.

## Checklist final

- ✅ Revelado falso por fotograma eliminado
- ✅ Indicador de espera bilingüe conservado
- ✅ Respuesta HTML/Markdown completa, con tablas, `<pre>` y fila de acciones
- ✅ Fundido/deslizamiento corto; sin animación si `prefers-reduced-motion: reduce`
- ✅ Bucle de scroll por fotograma eliminado; `shouldFollowTranscript` se mantiene
- ✅ API, BFF y móvil siguen en JSON
- ❌ Streaming SSE de tokens: no es seguro de extremo a extremo en el gateway actual
- ❌ Fidelidad PDF/copia y rediseño del chat móvil: fuera de alcance

## Evidencia

```bash
pnpm typecheck
pnpm test:unit
pnpm spec:validate:strict
pnpm quality:i18n
pnpm --filter @semse/web lint
```

- Typecheck OK
- `pnpm test:unit` — 2151 pass, 0 fail
- Spec strict — 0 errores
- Chat local: «Escribiendo…», respuesta HTML completa, fila de acciones
- Durante la aparición, `opacity` pasó de ~0.29 a ~0.54 con `translateY`; con movimiento reducido la animación quedó en `none`

## Siguientes pasos

- Fidelidad PDF/copia (mejora 5), en otro PR.
- Streaming real solo cuando el gateway, el BFF y el saneado HTML puedan emitir y pintar tokens sin romper plantillas ni el contrato móvil.
