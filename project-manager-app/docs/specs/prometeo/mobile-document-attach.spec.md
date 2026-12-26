---
id: "prometeo.mobile-document-attach"
title: "Adjuntar PDF, planos y Office en el chat móvil de Prometeo"
domain: "prometeo"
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
  - packages/shared/src/prometeo-attachments.ts
  - apps/web/components/ai/prometeo-attachments.ts
  - apps/mobile/src/screens/worker/PrometeoScreen.tsx
  - apps/mobile/src/api/prometeo.ts
  - apps/mobile/src/i18n/prometeo-catalog.ts
  - apps/mobile/package.json
  - apps/mobile/app.json
related_tests:
  - tests/unit/prometeo-workspace.test.ts
  - tests/unit/prometeo-mobile-document-attach.test.ts
  - tests/unit/prometeo-mobile-chat.test.ts
  - apps/mobile/src/screens/worker/PrometeoScreen.test.tsx
related_endpoints:
  - "POST /v1/evidence/presign"
  - "PUT /v1/uploads/files/:key"
  - "POST /v1/ai-models/prometeo/chat"
related_events: []
related_agents:
  - prometeo
last_verified: "2026-12-21"
privacyCritical: false
auditLog: false
sse: false
fsmTransicion: false
paymentGovernance: false
---

# Spec: adjuntar PDF, planos y Office en el móvil

> Contrato SDD 2.0. El propietario eligió esta mejora el 2026-12-21.
> Código, CI, merge, deploy y activación se registran por separado.

## 1. Problema y resultado

**Para quién:** quien conversa con Prometeo en el chat nativo del teléfono.

**Problema:** el chat móvil adjunta fotos de cámara o galería (hasta 6) y no puede elegir PDF, planos ni documentos de Office. El chat web ya adjunta esos archivos.

**Resultado esperado:** en el móvil se eligen PDF, imágenes, Office (`docx`/`xlsx`) y los demás tipos que el chat web ya acepta. El archivo sube por el mismo presign, llega al API con el mismo envelope y la lectura de planos no inventa medidas: lo que falte queda `[VERIFICAR CON CLIENTE]` / `[VERIFY WITH CLIENT]`.

## 2. Alcance

### Incluido

- Selector de documentos nativo (`expo-document-picker`, Expo SDK 57) para los tipos que el chat web ya acepta.
- Misma validación que web: tipos, 6 archivos por turno, 25 MB por archivo y 50 MB por turno.
- Chips con nombre y tipo, y opción de quitar, junto a las fotos.
- Reutilizar el presign existente y enviar el adjunto al chat como lo hace la web (`name`, `mimeType`, `fileId`, `type`).
- Textos ES/EN, español por defecto. Tamaños de modo obra.
- Configuración de la app para el módulo nativo. Hace falta un build nuevo de la app.

### Fuera de alcance

- Tarjetas de trabajo.
- Inventar un parser nuevo de planos o de Excel.
- Merge, deploy, producción o pagos.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance tenant/org/recurso | Puede | No puede |
|---|---|---|---|---|
| Usuario autenticado | `prometeo.chat` | su conversación y su tenant | adjuntar archivos permitidos a su turno | leer o subir archivos de otro tenant |

- Tenant boundary: el presign y el chat usan la sesión autenticada; la clave de almacenamiento incluye el tenant.
- Ownership: el adjunto viaja en el turno del usuario autenticado.
- Step-up: guardar un presupuesto leído de un plano sigue pidiendo confirmación.
- Datos `privacyCritical`: sin cambio de enrutado.
- Auditoría: sin evento nuevo.

## 4. Escenarios y criterios de aceptación

### P1 — elegir un PDF o un plano

```gherkin
DADO el chat móvil de Prometeo
CUANDO el usuario elige un PDF, un JPG o un PNG de plano
ENTONCES el archivo se valida con las mismas reglas que la web
Y se sube por el presign existente
Y aparece un chip con nombre y tipo y opción de quitar
Y al enviar, el API recibe name, mimeType, fileId y type como en la web
```

### P2 — Office y rechazo

```gherkin
DADO el selector de documentos
CUANDO el usuario elige un docx o un xlsx permitido
ENTONCES el archivo se acepta y se sube como application/octet-stream si el almacenamiento no admite ese MIME
CUANDO elige un ejecutable, supera 25 MB o ya hay 6 adjuntos
ENTONCES el archivo no se agrega y se muestra el error bilingüe
```

### P3 — lectura de planos

```gherkin
DADO un plano adjunto desde el móvil
CUANDO Prometeo lee el archivo
ENTONCES no inventa medidas
Y el dato ausente queda [VERIFICAR CON CLIENTE] o [VERIFY WITH CLIENT]
```

Casos borde:

- [ ] El dictado llena el campo y no envía
- [ ] Un chip de seguimiento sigue llenando el campo y no envía
- [ ] El modo obra agranda el botón de documentos y los chips a 48 dp
- [ ] Español por defecto e inglés si el idioma de la sesión lo es
- [ ] Las fotos de cámara y galería siguen funcionando

## 5. Contratos

### API — presign y chat existentes

```yaml
auth: required
permissions: [prometeo.chat]
input_schema: prometeoAttachmentSchema
output_schema: chat envelope existente
errors:
  400: validación
  401: sin sesión
effects:
  audit_log: sin cambio
  domain_event: ninguno
  sse: no
  payment_governance: no
```

### UI

```yaml
surfaces: [apps/mobile PrometeoScreen]
states: [loading, empty, ready, error]
required_behavior:
  - botón de documentos junto a cámara y galería
  - chips con nombre, tipo y quitar
  - validación compartida con web
```

### Agente/Prometeo

```yaml
tools: [lectura de planos existente]
source_citations_required: true
approval_policy: guardar presupuesto pide confirmación
forbidden_behavior:
  - inventar medidas o datos ausentes del plano
```

## 6. FSM, eventos y reconstrucción

- Estado/FSM afectado: ninguno
- Invariantes: `docs/foundation/DOMAIN_INVARIANTS.md`
- Eventos declarados: ninguno nuevo
- Productor + outbox atómico: no aplica
- Consumidores + idempotencia: no aplica
- Replay/rebuild: no aplica
- DLQ/compensación: no aplica

## 7. Datos y migración

- Modelos Prisma: sin cambio
- Migración: no aplica
- Compatibilidad hacia atrás: el chat web no cambia de contrato
- Rollback de código: revertir el PR
- Rollback/forward-fix de datos: no aplica

## 8. Observabilidad, despliegue y activación

- Feature flags: ninguno
- Evidencia de producción requerida: build nativo nuevo; esta sesión no despliega
- Señal de rollback: el selector de documentos no abre o el presign rechaza el archivo
- Owner operativo: semse-core

## 9. Tests requeridos

- [ ] Unitarios de validación compartida y de fuente móvil
- [ ] Jest móvil: elegir documento, chip, quitar y enviar el envelope
- [ ] Lectura de planos conserva `[VERIFICAR CON CLIENTE]`
- [ ] UI de error al rechazar tipo o tamaño

## 10. Mapa de implementación

### API

- Sin cambio de contrato. Reutiliza presign, upload y `POST /v1/ai-models/prometeo/chat`.

### Web

- `apps/web/components/ai/prometeo-attachments.ts` reexporta la validación compartida.

### Móvil/Packages

- `apps/mobile/src/screens/worker/PrometeoScreen.tsx`
- `apps/mobile/src/api/prometeo.ts`
- `packages/shared/src/prometeo-attachments.ts`

### Tests

- `tests/unit/prometeo-mobile-document-attach.test.ts`
- `apps/mobile/src/screens/worker/PrometeoScreen.test.tsx`

## 11. Investigación externa

- Documentación Expo SDK 57 de `expo-document-picker`.
- Aplicado ahora: `getDocumentAsync` con `copyToCacheDirectory: true`.
- Backlog: lectura de hojas de cálculo si el parser aún no extrae xlsx.
- Descartado: iCloud container; el selector del sistema no lo necesita.

## 12. Gates de cierre

- [ ] Spec enlazado por `pnpm spec:index`
- [ ] Spec, plan, tasks, analyze y checklist coherentes
- [ ] Tests derivados del spec y verdes
- [ ] `pnpm spec:validate:strict` verde
- [ ] Migración: no aplica
- [ ] CI `PASS`
- [ ] PR fusionado: fuera de esta sesión
- [ ] Deployment: fuera de esta sesión
- [ ] Activación: fuera de esta sesión
