---
type: plan
feature: "Sugerencias de seguimiento después de cada respuesta de Prometeo"
domain: "prometeo"
spec: "docs/specs/prometeo/follow-up-suggestions.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/prometeo-follow-up-suggestions-e794"
date: "2026-12-21"
---

# Plan técnico: sugerencias de seguimiento

## 1. Snapshot de verdad

- Base: `cursor/prometeo-field-mode-3cd5` @ `887dd01e8ba8528434a8807821277729be2ac09f`
- SHA desplegado API: no consultado (fuera de alcance)
- SHA desplegado Web: no consultado (fuera de alcance)
- Estado de servicios: no consultado
- Estado de migraciones: no aplica
- Flags/allowlists: no aplica
- Drift o deuda previa: `suggestionsFromContext` arma chips solo al abrir. Tras una respuesta no hay seguimiento. La fila de acciones de #1318 ya agrupa copia, PDF y valoración.

## 2. Constitution check

- [x] Spec aprobado antes de código (elección explícita del propietario)
- [x] Tenant/org/ownership y RBAC definidos (sin cambio de backend)
- [x] Evidence/Payment Governance revisados si aplica (los chips no aprueban evidencia ni pagos)
- [x] Audit/events definidos para cambios críticos (sin cambio)
- [x] Tests preceden implementación
- [x] No se expone secreto ni se agrega backend paralelo
- [x] Código, CI, merge, deploy y activación se medirán por separado

## 3. Arquitectura y autoridad

- Selección: función pura en `@semse/shared/prometeo-suggestions`, sin modelo
- Textos: catálogos web y móvil
- UI web: `AgentChatPanel`, debajo de `PrometeoReplyActions`
- UI móvil: `PrometeoScreen`, debajo de la fila de acciones, con tamaños de modo obra
- Chat: contrato existente `POST /v1/ai-models/prometeo/chat`

## 4. Decisiones

- Los chips llenan el campo. Así el usuario revisa la pregunta y un chip de PDF no descarga nada.
- No se llama al modelo: la selección es barata, repetible y no añade latencia ni costo.
- Los chips iniciales siguen enviando al pulsar, como hoy, y solo se ven al abrir.
