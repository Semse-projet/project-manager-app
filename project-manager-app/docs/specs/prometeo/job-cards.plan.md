---
type: plan
feature: "Respuestas de obra en tarjetas con acciones"
domain: "prometeo"
spec: "docs/specs/prometeo/job-cards.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/prometeo-job-cards-2606"
date: "2026-12-21"
---

# Plan técnico: tarjetas de obra

## 1. Snapshot de verdad

- Base: `cursor/prometeo-mobile-document-attach-4f20`
- SHA desplegado API: no consultado (fuera de alcance)
- SHA desplegado Web: no consultado (fuera de alcance)
- Estado de servicios: no consultado
- Estado de migraciones: no aplica
- Flags/allowlists: no aplica
- Drift: las respuestas de obra ya salen como HTML o Markdown. Las mutaciones ya viven en `proposedActions` y en el Tool Registry.

## 2. Constitution check

- [x] Spec aprobado antes de código (elección explícita del propietario)
- [x] Tenant/org/ownership y RBAC definidos (sin lectura nueva)
- [x] Evidence/Payment Governance revisados: la tarjeta no aprueba evidencia ni libera dinero
- [x] Audit/events definidos para cambios críticos (sin evento nuevo; la invocación reutiliza la auditoría del registro)
- [x] Tests preceden el cierre
- [x] No se expone secreto ni se agrega backend paralelo
- [x] Código, CI, merge, deploy y activación se miden por separado

## 3. Arquitectura y autoridad

- Detección pura en `@semse/shared/prometeo-job-cards`, sin modelo extra
- Web: `PrometeoJobCards` encima de `AppearingAssistantReply`
- Móvil: el mismo modelo encima de `PrometeoReplyView`, con 48 dp en modo obra
- Navegación directa a `/jobs/:id` o a la ruta interna que ya vino en la respuesta
- Mutación: `window.confirm` / `Alert.alert` y después `invokePrometeoTool` con el namespace y la herramienta del registro

## 4. Decisiones

- Una sección o una tabla solo cuenta si el encabezado es de cronograma, presupuesto SEMSE, evidencia pendiente o lista de trabajos. "Área / Qué" y el despiece de materiales se quedan en tabla.
- El id de hito tiene que traer un dígito y al menos cuatro caracteres, para no tomar la palabra "schedule".
- PDF y WhatsApp reutilizan el texto real de la respuesta. WhatsApp en la web usa `wa.me` con los primeros 1500 caracteres.
- Si el título coincide con más de un trabajo del contexto, no hay botón de abrir.
