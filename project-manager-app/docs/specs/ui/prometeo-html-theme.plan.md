---
type: plan
feature: "Adaptar las plantillas HTML de Prometeo al tema claro y oscuro"
domain: "ui"
spec: "docs/specs/ui/prometeo-html-theme.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/prometeo-html-theme-1378"
date: "2026-12-20"
---

# Plan técnico: plantillas HTML de Prometeo según el tema

## 1. Snapshot de verdad

- Base: `cursor/unify-prometeo-chat-8a25` @ `0b348ca1812301588cf14485178d75a666967145`
- SHA desplegado API: no consultado (fuera de alcance)
- SHA desplegado Web: no consultado (fuera de alcance)
- Estado de servicios: no consultado
- Estado de migraciones: no aplica
- Flags/allowlists: no aplica
- Drift o deuda previa: `AssistantReply` aplica `node.style` inline de la plantilla clara

## 2. Constitution check

- [x] Spec aprobado antes de código (elección explícita del propietario)
- [x] Tenant/org/ownership y RBAC definidos (sin cambio de backend)
- [x] Evidence/Payment Governance revisados si aplica (sin cambio)
- [x] Audit/events definidos para cambios críticos (sin cambio)
- [x] Tests preceden implementación
- [x] No se expone secreto ni se agrega backend paralelo
- [x] Código, CI, merge, deploy y activación se medirán por separado

## 3. Arquitectura y autoridad

- Fuente de verdad del HTML: `packages/shared/src/prometeo-html.ts` (sin cambio de estilos de producto)
- Superficie de pintado: `apps/web/app/components/prometeo/AssistantReply.tsx`
- PDF: `packages/shared/src/prometeo-pdf.ts` (sin cambio)
- Copia: `packages/shared/src/prometeo-message.ts` (sin cambio)

## 4. Enfoque

1. Tests que fallen mientras el render aplique Arial y los hex claros de la plantilla.
2. Mapear estilos inline a tokens al pintar el árbol React.
3. Inyectar CSS acotado a `.prometeo-reply` para listas, tablas, `<pre>` y callouts de verificación.
4. Confirmar que `PROMETEO_HTML_STYLES`, PDF y copia no cambian.
5. Typecheck, tests unitarios y, si el entorno lo permite, capturas claro/oscuro.

## 5. Riesgos

- Los estilos inline ganan a una hoja sin `!important`; el mapeo al render y el CSS acotado deben cubrir ambos.
- No concatenar sufijos hex a `var(--token)`.
- No alterar `PROMETEO_RESPONSIVE_CSS` compartido si el documento HTML de otros canales lo usa.
