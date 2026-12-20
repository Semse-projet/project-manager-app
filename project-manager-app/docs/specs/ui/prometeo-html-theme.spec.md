---
id: "ui.prometeo-html-theme"
title: "Adaptar las plantillas HTML de Prometeo y su tipografía al tema claro y oscuro"
domain: "ui"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-core"
risk: "low"
code_status: "COMPLETE"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - apps/web/app/components/prometeo/AssistantReply.tsx
  - apps/web/app/components/prometeo/prometeo-reply-theme.ts
  - packages/shared/src/prometeo-html.ts
related_tests:
  - tests/unit/prometeo-reply-theme.test.ts
  - tests/unit/prometeo-html.test.ts
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
related_events: []
related_agents:
  - prometeo
last_verified: "2026-12-20"
privacyCritical: false
auditLog: false
sse: false
fsmTransicion: false
paymentGovernance: false
---

# Spec: plantillas HTML de Prometeo según el tema

> Contrato SDD 2.0. El propietario eligió esta mejora el 2026-12-20.
> Código, CI, merge, deploy y activación se registran por separado.

## 1. Problema y resultado

**Para quién:** cualquier persona autenticada que lee una respuesta de Prometeo en la web.

**Problema:** la API entrega HTML limpio con colores de fondo claro (`#1a1a1a`, `#f4f6f9`, `#f9fafb`, `#fff7ed`, `#eff6ff`) y fuente Arial. Tras unificar el chat con los tokens de la app, esas respuestas se pintan tal cual y dejan de verse nativas en modo claro y oscuro.

**Resultado esperado:** al pintar la respuesta en pantalla, los colores y la tipografía de la plantilla se mapean a los tokens del tema (`--bg`, `--surface`, `--raised`, `--ink`, `--border`, `--muted`, `--brand` y la fuente de la app). Tablas, listas, encabezados, bloques de código y avisos `[VERIFICAR CON CLIENTE]` / `[VERIFY WITH CLIENT]` quedan legibles en ambos temas. El HTML que genera la API, el PDF y la copia para email/WhatsApp conservan su estilo claro propio.

## 2. Alcance

### Incluido

- Mapeo solo en el render web (`AssistantReply` y el chat unificado).
- CSS acotado a `.prometeo-reply` y overrides de los estilos inline de la plantilla.
- Misma fuente que el resto de la app.
- Contraste legible de texto, tablas, listas, encabezados, `<pre>` y callouts.
- Textos de UI bilingües es/en; no se añaden cadenas nuevas salvo que haga falta.

### Fuera de alcance

- Cambiar el HTML que genera la API o `PROMETEO_HTML_STYLES`.
- PDF, copia para email/WhatsApp y chat móvil nativo.
- Fila de botones de acción, parpadeo del revelado y fidelidad PDF/copia.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Usuario autenticado | `prometeo.chat` | su tenant | leer la respuesta tematizada | alterar el HTML persistido o el PDF |

- Tenant boundary: sin cambio.
- Ownership/resource policy: sin cambio.
- Step-up o aprobación humana: sin cambio.
- Datos `privacyCritical`: sin cambio.
- Requisitos de auditoría: sin cambio.

## 4. Escenarios y criterios de aceptación

### P1 — respuesta HTML nativa al tema

```gherkin
DADO una respuesta HTML de Prometeo con la plantilla de producto
CUANDO se pinta en el chat web
ENTONCES el texto usa --ink y la fuente de la app
Y las secciones, tablas, badges y callouts usan tokens del tema
Y el HTML original de la respuesta no cambia
```

### P2 — PDF y copia intactos

```gherkin
DADO la misma respuesta HTML
CUANDO se exporta a PDF o se copia para email o WhatsApp
ENTONCES se conserva el estilo claro de esos canales
```

Casos borde:

- [ ] Tema claro y tema oscuro
- [ ] Marcadores `[VERIFICAR CON CLIENTE]` y `[VERIFY WITH CLIENT]`
- [ ] MarkdownLite sigue igual cuando la respuesta no es HTML

## 5. Contratos

- UI: `AssistantReply` pinta el árbol React; el mapeo ocurre al render.
- HTML de API: `PROMETEO_HTML_STYLES` no se modifica.
- Tema: tokens CSS de `apps/web/app/globals.css`.

## 6. Entrega

Implementación en un PR borrador con base `cursor/unify-prometeo-chat-8a25`. Merge, deploy y activación quedan fuera de esta sesión.
