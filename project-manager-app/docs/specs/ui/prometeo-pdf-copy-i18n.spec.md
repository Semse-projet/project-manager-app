---
id: "ui.prometeo-pdf-copy-i18n"
title: "Arreglar tablas, hora local y nombre en el PDF, copia enriquecida y textos bilingües"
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
  - packages/shared/src/prometeo-pdf.ts
  - packages/shared/src/prometeo-message.ts
  - apps/web/components/ai/agent-chat-panel.tsx
  - apps/web/components/ai/prometeo-reply-actions.tsx
  - apps/web/app/components/prometeo/PrometeoCopyAsMenu.tsx
  - apps/web/app/components/prometeo/prometeo-clipboard.ts
  - apps/web/lib/language-context.tsx
  - apps/mobile/src/screens/worker/PrometeoScreen.tsx
related_tests:
  - tests/unit/prometeo-pdf.test.ts
  - tests/unit/prometeo-message.test.ts
  - tests/unit/prometeo-reply-actions.test.ts
  - tests/unit/prometeo-unified-surface.test.ts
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

# Spec: PDF, copia enriquecida y textos bilingües de Prometeo

> Contrato SDD 2.0. El propietario eligió esta mejora el 2026-12-20.
> Código, CI, merge, deploy y activación se registran por separado.

## 1. Problema y resultado

**Para quién:** cualquier persona autenticada que exporta, copia o usa el chat de Prometeo en español o inglés.

**Problema:** el PDF aplana las tablas porque se arma con el texto `plain`; las horas salen en UTC; el nombre de la cuenta no aparece; el archivo se llama siempre `prometeo.pdf` o `prometeo-reporte.pdf`; «Copiar para email» pega el HTML como texto plano; y varios textos del chat web siguen en español cuando la app está en inglés.

**Resultado esperado:** el PDF conserva tablas reales con el diseño de marca ya existente, muestra la hora local etiquetada, incluye el nombre de la cuenta cuando está disponible y usa un nombre de archivo con fecha. La copia para email deja HTML enriquecido y un texto plano de respaldo. Los textos de UI del chat web salen del catálogo ES/EN, con español por defecto.

## 2. Alcance

### Incluido

- Pasar al PDF el cuerpo original (HTML o Markdown), no el `plain` aplanado.
- Formatear fechas del PDF en la zona horaria del usuario cuando exista; si no, UTC etiquetado.
- Incluir el nombre visible de la cuenta firmada cuando esté disponible.
- Nombrar el archivo `prometeo-AAAA-MM-DD.pdf`, con proyecto o trabajo si hay nombre.
- Copiar email con `ClipboardItem` (`text/html` + `text/plain`).
- Mover al catálogo los textos de UI del chat web que aún estén fijos en español.
- Conservar las plantillas HTML limpias de las respuestas de Prometeo.

### Fuera de alcance

- Rediseño del chat móvil nativo.
- Streaming SSE de tokens.
- Cambios de Prisma, pagos, producción o merge.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Usuario autenticado | `prometeo.chat` | su tenant | exportar, copiar y leer el chat en su idioma | alterar el HTML persistido ni el contrato JSON |

- Tenant boundary: sin cambio.
- Ownership/resource policy: el PDF solo incluye el nombre de la cuenta de la sesión actual.
- Step-up o aprobación humana: sin cambio.
- Datos `privacyCritical`: el nombre visible ya pertenece a la cuenta firmada; no se registra en logs.
- Requisitos de auditoría: sin cambio.

## 4. Escenarios y criterios de aceptación

### P1 — el PDF conserva tablas, hora local y nombre

```gherkin
DADO una respuesta de Prometeo con una tabla HTML o Markdown
CUANDO la persona exporta esa respuesta o la conversación
ENTONCES el PDF dibuja una tabla real, con encabezado, filas cebra y saltos de página
Y la fecha usa la zona horaria local cuando está disponible, etiquetada
Y si hay nombre de cuenta, aparece en la portada
Y el archivo se llama prometeo-AAAA-MM-DD.pdf, con proyecto o trabajo si hay nombre
```

### P2 — copia enriquecida y UI bilingüe

```gherkin
DADO una respuesta con formato
CUANDO la persona elige «Copiar para email»
ENTONCES el portapapeles recibe text/html y text/plain
Y al pegar en un correo se conserva el formato
Y con la app en inglés, cerrar, enviar, limpiar, archivo, cámara, saludo, sugerencias, sin proyecto, demo y la pista de Enter salen en inglés
```

Casos borde:

- [ ] Sin zona horaria válida, el PDF etiqueta UTC
- [ ] Sin nombre de cuenta, la portada omite esa fila
- [ ] Si `ClipboardItem` no está disponible, se copia el texto plano, no el código HTML
- [ ] El chat móvil nativo no se rediseña; solo cambian PDF, nombre de archivo y copia de email

## 5. Contratos

- API: `POST /v1/ai-models/prometeo/chat` sigue devolviendo el envelope JSON.
- PDF: `buildPrometeoPdf` acepta `timeZone` y sigue aceptando HTML/Markdown.
- UI: textos nuevos viven en `apps/web/lib/language-context.tsx`.
- Móvil: no cambia el layout del chat; sí el PDF, el nombre de archivo y la copia de email.

## 6. Entrega

Implementación en un PR borrador con base `cursor/prometeo-smooth-reply-89af`. Merge, deploy y activación quedan fuera de esta sesión.
