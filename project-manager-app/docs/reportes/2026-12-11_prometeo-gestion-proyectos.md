# Prometeo: gestión de proyectos para contratistas

## Resumen

Prometeo, en `POST /v1/ai-models/prometeo/chat`, ahora trata un proyecto nuevo como lo pide el prompt de producto: pregunta lo que falta y, con tipo de trabajo, inicio, duración y monto, entrega la tabla de hitos, 3 riesgos y un mensaje de confirmación. El intent es `project_management` y lo responde Planner, sin reemplazar estimados, agenda, mensajes genéricos ni el escalamiento de «liberar pago».

## Checklist final

- ✅ Prompt de producto en `orchestrator/project-management/project-management.prompt.ts`, con la frase de cierre completa.
- ✅ Cálculo determinista de días hábiles, reparto 20-30% / 10-15%, montos al centavo, cuellos de botella, hito de contrato (título ≤ 50), priorización con trabajos del contexto y mensajes WhatsApp/email.
- ✅ El chat no llama al modelo cuando esa respuesta alcanza. No crea hitos ni mueve escrow.
- ✅ Spec `prometeo.project-management-assistant` (IMPLEMENTED, sin deploy ni activación).
- ❌ No se probó PrometeoScreen en un emulador. Solo cambió el texto de ayuda.

## Evidencia

```bash
cd project-manager-app/apps/api
SEMSE_ALLOW_HEADER_IDENTITY=true NODE_ENV=test node --experimental-strip-types --test \
  test/project-management.planner.test.ts \
  test/prometeo-orchestrator.service.test.ts \
  test/prometeo-project-management.chat.test.ts \
  test/jev-agent-router.test.ts \
  test/ai-models.controller.test.ts
```

43 tests de Prometeo, 0 fallos. En local, `tests/unit` quedó en 2051 pass / 0 fail. La primera pasada de `apps/api` (`scripts/run-tests.mjs`) dio 4228 pass y 1 fallo en `prometeo-chat-history.test.ts`: el controlador normaliza el historial una vez (`const history = normalizeConversationHistory(...)`) y esa variable es la que viaja en la petición al modelo. La aserción quedó alineada con esa forma. Segunda pasada del API: 4229 pass, 0 fail, 42 skipped. `pnpm spec:validate:strict --base-ref origin/main`: 0 errores. ESLint de los archivos tocados: limpio.

## Cómo probarlo

En el chat de Prometeo:

`Proyecto nuevo de pintura, inicio 16/03/2026, dura 3 semanas, monto 8500 USD`

## Siguientes pasos

- CI del PR, y solo después merge, deploy y una conversación real en el SHA desplegado.
- Feriados y guardar el cronograma como hitos, con confirmación humana, quedan fuera.
