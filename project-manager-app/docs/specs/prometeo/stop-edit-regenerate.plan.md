---
type: plan
feature: "Detener, editar y regenerar en el chat de Prometeo"
domain: "prometeo"
spec: "docs/specs/prometeo/stop-edit-regenerate.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/prometeo-stop-edit-regenerate-ee62"
date: "2026-12-21"
---

# Plan técnico: detener, editar y regenerar

## 1. Snapshot de verdad

- Base: `cursor/prometeo-follow-up-suggestions-e794` @ `664e850ce8026497b7caefad059e5572e78b2913`
- SHA desplegado API: no consultado (fuera de alcance)
- SHA desplegado Web: no consultado (fuera de alcance)
- Estado de servicios: no consultado
- Estado de migraciones: no aplica
- Flags/allowlists: no aplica
- Drift o deuda previa: el botón Enviar se deshabilita mientras espera; Regenerar solo aparece si la respuesta se cortó; el historial guardado solo agrega turnos.

## 2. Constitution check

- [x] Spec aprobado antes de código (elección explícita del propietario)
- [x] Tenant/org/ownership y RBAC definidos
- [x] Evidence/Payment Governance revisados si aplica (sin cambio de pagos)
- [x] Audit/events definidos para cambios críticos (sin cambio)
- [x] Tests preceden implementación
- [x] No se expone secreto ni se agrega backend paralelo
- [x] Código, CI, merge, deploy y activación se medirán por separado

## 3. Arquitectura y autoridad

- Recorte del hilo: función pura en `@semse/shared/prometeo-thread-edit`
- Chat: `POST /v1/ai-models/prometeo/chat` con `replaceStoredHistory`
- Persistencia: `PrometeoConversationService.replaceMessages`, filtrada por tenant y usuario
- UI web: `AgentChatPanel`, `AbortController`
- UI móvil: `PrometeoScreen`, `AbortController` vía `apiFetch`
- Textos: catálogos web y móvil

## 4. Riesgos

- Si el servidor termina después de Detener, el historial guardado puede incluir ese turno hasta el siguiente Reintentar, Editar o Regenerar, que reescribe el hilo.
- Cancelar en el cliente no garantiza que el modelo deje de generar en el proveedor.
