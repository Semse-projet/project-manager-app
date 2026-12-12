# Prometeo: respuestas cortadas y misión visible

## Resumen

En producción, después de las respuestas HTML de Prometeo, el chat mostraba tres fallos juntos: el modelo se cortaba a mitad de una etiqueta y el resto (`td style="padding: 10px; border-bottom:`) se pintaba como texto; debajo aparecía la misión interna, la ruta y el contexto operativo; y a veces llegaba JSON o un payload de herramienta en lugar de una respuesta.

## Causa

- El chat no pedía `maxTokens`. Claude queda en 1024 y DeepSeek en 4096. El HTML con estilos inline se corta a mitad de atributo.
- Si el corte se come el `<`, el parser tomaba `td style="…"` como texto.
- `StructuredResponseCards` pintaba misión, bloques de ruta/contexto y la fuente en cada respuesta.
- Una pregunta de cotización no tenía palabra clave y la intención quedaba en `unknown`.

## Cambio

- Presupuesto de salida del chat: 8192.
- El saneador tira la cola incompleta, cierra las etiquetas abiertas y no deja fragmentos de etiqueta como texto. Si no se puede recuperar, queda texto limpio.
- JSON, sobres y payloads de herramienta no se muestran: se usa el mensaje humano o una frase de respuesta incompleta.
- La misión, la ruta, las herramientas y la fuente quedan en un `<details>` cerrado, solo para admin.
- «cotización», «cotizar» y «quote» clasifican como estimado.

## Checklist final

- ✅ HTML truncado (a mitad de etiqueta, de atributo y de tabla) cubierto con tests
- ✅ JSON de herramienta no llega al texto visible
- ✅ Chat web y móvil usan el mismo presentador
- ✅ Spec no aplica: es un arreglo del render y del presupuesto ya existentes

## Evidencia

- `node --experimental-strip-types --test tests/unit/prometeo-html.test.ts tests/unit/prometeo-workspace.test.ts tests/unit/markdown-lite.test.ts tests/unit/shared.test.ts` — pass
- `SEMSE_ALLOW_HEADER_IDENTITY=true NODE_ENV=test node --experimental-strip-types --test apps/api/test/prometeo-project-management.chat.test.ts apps/api/test/prometeo-orchestrator.service.test.ts` — pass
- Render de `AssistantReply` con la cola `Contingenciatd style="padding: 10px; border-bottom:`: tabla con «Contingencia», sin el atributo. Un JSON `namespace/tool` se pinta como «La respuesta quedó incompleta…».

## Siguientes pasos

- No fusionar desde esta sesión. Producción sigue con el build anterior hasta el merge humano.
