---
id: "ui.prometeo-unified-surface"
title: "Unificar el panel y el Copilot en un solo Prometeo con el tema de la app"
domain: "ui"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-core"
risk: "medium"
code_status: "COMPLETE"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - apps/web/app/(app)/layout.tsx
  - apps/web/components/ai/agent-chat-panel.tsx
  - apps/web/app/components/prometeo/PrometeoCopilot.tsx
  - apps/web/app/components/prometeo/CopilotChat.tsx
  - apps/web/lib/language-context.tsx
related_tests:
  - tests/unit/prometeo-unified-surface.test.ts
  - tests/unit/prometeo-copilot-quick-actions.test.ts
  - tests/unit/prometeo-widget-real-chat.test.ts
  - tests/unit/prometeo-mascot.test.ts
related_endpoints:
  - "POST /v1/ai-models/prometeo/chat"
  - "POST /v1/prometeo/copilot/message"
  - "POST /v1/prometeo/copilot/action/execute"
  - "POST /v1/prometeo/copilot/mission/create"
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

# Spec: un solo Prometeo en web

> Contrato SDD 2.0. El propietario eligió esta mejora el 2026-12-20.
> Código, CI, merge, deploy y activación se registran por separado.

## 1. Problema y resultado

**Para quién:** cualquier persona autenticada en la web de SEMSE.

**Problema:** el layout autenticado monta dos chats de Prometeo a la vez. Uno abre a pantalla completa con un diseño oscuro fijo; el otro abre una ventana clara. Hay dos botones abajo a la derecha y dos experiencias con estilos opuestos.

**Resultado esperado:** un solo punto de entrada y un solo chat, con los tokens de tema de la app (`--bg`, `--surface`, `--ink`, `--border`, `--muted`, `--brand` y el resto del sistema), de modo que siga el modo claro y el oscuro. Se conservan todas las funciones de ambas superficies.

## 2. Alcance

### Incluido

- Un solo montaje en `apps/web/app/(app)/layout.tsx`.
- Un solo botón flotante: la mascota de Prometeo, con el desplazamiento a la izquierda en Cronos móvil.
- El chat unificado conserva: lectura de planos/documentos, adjuntos de archivo y cámara, acciones rápidas del Copilot, memoria, valoración, copiar, exportar PDF, continuar/regenerar, reglas del panel de misión/depuración (solo admin, plegado en Detalles, oculto en móvil), avisos del tablero que rellenan el campo sin abrir el chat solos, y acciones mutantes con confirmación vía Tool Registry.
- Si una superficie tiene una función que la otra no tiene, la unificada la conserva.
- Textos de UI bilingües es/en, español por defecto, vía el catálogo de idioma.
- Las respuestas de Prometeo siguen usando las plantillas HTML actuales.

### Fuera de alcance

- Recolorear las plantillas HTML de las respuestas.
- Fila de botones de acción, parpadeo del revelado, fidelidad PDF/copia, chat móvil nativo.
- Cambios de API, Prisma, pagos o producción.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Usuario autenticado | `prometeo.chat` | su tenant | abrir el chat, preguntar, adjuntar | ejecutar una mutación sin confirmación |
| Admin | rol admin / ruta `/admin` | su tenant | ver Detalles de misión y depuración en escritorio | ver Detalles en móvil |

- Tenant boundary: las llamadas siguen el BFF existente.
- Ownership/resource policy: sin cambio.
- Step-up o aprobación humana: las acciones mutantes siguen pidiendo `window.confirm` y pasan por Tool Registry.
- Datos `privacyCritical`: sin cambio de routing.
- Requisitos de auditoría: sin cambio.

## 4. Escenarios y criterios de aceptación

### P1 — un solo Prometeo

```gherkin
DADO un usuario autenticado en cualquier pantalla de la app
CUANDO mira la esquina inferior
ENTONCES ve un solo botón de Prometeo (la mascota)
Y al pulsarlo abre un solo chat
Y el chat usa --surface, --ink y --border
Y no queda montado un segundo chat
```

### P2 — se conservan las funciones

```gherkin
DADO el chat unificado abierto
CUANDO el usuario adjunta un archivo, usa una acción rápida, valora, copia, exporta PDF, continúa o regenera
ENTONCES cada función sigue disponible
Y una acción mutante pide confirmación antes de invocar el Tool Registry
```

### P3 — avisos y depuración

```gherkin
DADO un aviso en el tablero del trabajador
CUANDO se muestra el aviso
ENTONCES el chat no se abre solo
Y al pulsar el aviso se rellena el campo
Y el panel Detalles solo aparece para admin, plegado, y no en móvil
```

Casos borde:

- [ ] Un modal abierto oculta el botón flotante
- [ ] En Cronos móvil el botón pasa a la izquierda
- [ ] Cambiar de tema claro/oscuro cambia el chat
- [ ] Cambiar de idioma cambia los textos de UI

## 5. Contratos

- UI: un montaje, un FAB `data-testid="prometeo-fab"`, un panel.
- BFF: se reutilizan `/api/semse/cortex/chat` y `/api/semse/prometeo/copilot/*`.
- Tema: tokens CSS de `apps/web/app/globals.css`.

## 6. Entrega

Implementación en un PR borrador. Merge, deploy y activación quedan fuera de esta sesión.
