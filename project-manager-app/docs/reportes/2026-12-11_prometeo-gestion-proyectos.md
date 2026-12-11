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

43 tests de Prometeo, 0 fallos. En local, `tests/unit` quedó en 2051 pass / 0 fail. La primera pasada de `apps/api` (`scripts/run-tests.mjs`) dio 4228 pass y 1 fallo en `prometeo-chat-history.test.ts`: el controlador normaliza el historial una vez (`const history = normalizeConversationHistory(...)`) y esa variable es la que viaja en la petición al modelo. La aserción quedó alineada con esa forma. Segunda pasada del API: 4229 pass, 0 fail, 42 skipped. Tras las correcciones del review, la suite del API quedó en 4237 pass, 0 fail, 42 skipped.

El review dejó ocho correcciones, cubiertas con tests: duración acotada a 1300 días hábiles (un número enorme ya no cuelga el proceso), montos con miles y centavos, un mensaje de seguimiento con varios datos completa el intake, un aviso de retraso no se convierte en cronograma, el borrador de hito conserva alcance y exclusiones, Marta no recibe la respuesta determinista, los trabajos cerrados o cancelados no se subcontratan, y un anticipo no dice que el hito ya cerró.

## Formato HTML e idioma (segunda ronda)

La respuesta determinista de gestión de proyectos sale en el HTML del encargo (envoltorio, secciones, tabla con encabezado azul, badges, caja de alerta y caja de información). Si hay un trabajo vencido, bloqueado o en disputa, la alerta roja va antes del primer título. El texto para el cliente sigue en un bloque para copiar, en texto plano.

El idioma lo decide el mensaje: español por defecto, inglés si el texto está en inglés. `detectLanguage` ya existía y ahora acepta un idioma de respaldo. La web reutiliza el camino de MarkdownLite (sin `dangerouslySetInnerHTML`) mediante `AssistantReply`. El móvil reutiliza `react-native-webview` con JavaScript apagado.

### Mejorado

- `detectLanguage` y la instrucción de idioma de Prometeo.
- Persona de Prometeo y prompt de gestión de proyectos.
- Planificador (tabla, riesgos, confirmación, plazo e intake en HTML y en los dos idiomas).
- Saneamiento en `buildPrometeoChatEnvelope`.
- Pintado en el panel de chat, CopilotChat y la página de copiloto, apoyados en MarkdownLite.
- PrometeoScreen, con el WebView que ya estaba en la app.
- Spec y este reporte.

### Nuevo, porque no había equivalente

- `packages/shared/src/prometeo-html.ts`: constructores, saneamiento y árbol HTML. StatusBadge es cromo de la app, no el HTML de la respuesta. `public-sanitizer` redacta datos personales, no HTML.
- `project-management.copy.ts`: títulos, badges y encabezados en español e inglés.
- `AssistantReply.tsx`: pinta ese HTML como nodos React.

## Cómo probarlo

En el chat de Prometeo, en español:

`Proyecto nuevo de pintura, inicio 16/03/2026, dura 3 semanas, monto 8500 USD`

En inglés:

`New painting project, start 03/16/2026, lasts 3 weeks, amount 8500 USD`

## Siguientes pasos

- CI del PR, y solo después merge, deploy y una conversación real en el SHA desplegado.
- Feriados y guardar el cronograma como hitos, con confirmación humana, quedan fuera.
