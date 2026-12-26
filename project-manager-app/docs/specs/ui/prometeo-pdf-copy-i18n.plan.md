---
type: plan
feature: "Arreglar tablas, hora local y nombre en el PDF, copia enriquecida y textos bilingües"
domain: "ui"
spec: "docs/specs/ui/prometeo-pdf-copy-i18n.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/prometeo-pdf-copy-i18n-019c"
date: "2026-12-20"
---

# Plan técnico: PDF, copia enriquecida y textos bilingües de Prometeo

## 1. Snapshot de verdad

- Base: `cursor/prometeo-smooth-reply-89af` @ `6a53c9d6b6ecf4aef8db756d20935aa7a34051c8`
- SHA desplegado API: no consultado (fuera de alcance)
- SHA desplegado Web: no consultado (fuera de alcance)
- Estado de servicios: no consultado
- Estado de migraciones: no aplica
- Flags/allowlists: no aplica
- Drift o deuda previa: el generador PDF ya sabe pintar tablas HTML/Markdown, pero web y móvil le pasan `canonicalPrometeoMessage(...).plain`, que aplana cada fila a `Encabezado: valor`. `formatStamp` usa UTC. `userName` existe en el PDF y no se rellena. El nombre de archivo está fijo. `writePrometeoClipboard` usa `writeText`. Varias claves del catálogo ya existen y no se usan en el saludo, las sugerencias de agentes ni el distintivo DEMO.

## 2. Constitution check

- [x] Spec aprobado antes de código (elección explícita del propietario)
- [x] Tenant/org/ownership y RBAC definidos (sin cambio de backend)
- [x] Evidence/Payment Governance revisados si aplica (sin cambio)
- [x] Audit/events definidos para cambios críticos (sin cambio)
- [x] Tests preceden implementación
- [x] No se expone secreto ni se agrega backend paralelo
- [x] Código, CI, merge, deploy y activación se medirán por separado

## 3. Arquitectura y autoridad

- PDF: `packages/shared/src/prometeo-pdf.ts` (`blocksFromSource` ya reconstruye tablas)
- Formato canónico: `packages/shared/src/prometeo-message.ts` (`plain` sigue aplanando tablas para texto/WhatsApp)
- Copia web: `prometeo-clipboard.ts` + `PrometeoCopyAsMenu`
- Nombre de cuenta: `fetchMyProfile().displayName` en web; `fetchProfile().displayName` en móvil
- Zona horaria: `Intl.DateTimeFormat().resolvedOptions().timeZone` en el cliente; el generador cae a UTC etiquetado
- Catálogo: `apps/web/lib/language-context.tsx`

## 4. Datos y migración

- Cambio Prisma: ninguno

## 5. UI

- El chat web sigue pintando las plantillas HTML de Prometeo sin rediseño
- El chat móvil nativo no se rediseña
- Textos de UI bilingües ES/EN, español por defecto

## 6. Verificación

- Tests unitarios de PDF, copia, nombre de archivo y catálogo
- `pnpm typecheck` y `pnpm test:unit`
- PDF de muestra con tabla en `/opt/cursor/artifacts/`
