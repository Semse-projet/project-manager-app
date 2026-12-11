---
type: plan
feature: "Prometeo gestión de proyectos"
domain: "prometeo"
spec: "docs/specs/prometeo/project-management-assistant.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/prometeo-gestion-proyectos-b12f"
date: "2026-12-11"
---

# Plan técnico: Prometeo gestión de proyectos

## 1. Snapshot de verdad

- El chat vive en `POST /v1/ai-models/prometeo/chat`.
- Las personas están en `PrometeoOrchestratorService`. El modo contratista (estimado, materiales, precio, mensaje) no se reemplaza.
- No hay migración, flag ni escritura de dominio.

## 2. Constitution check

- [x] Spec escrito antes de cerrar el código, con el prompt de producto como contrato
- [x] Tenant y RBAC: el mismo permiso `agents:run:create` y el mismo contexto operativo
- [x] Payment Governance: borrador de texto, sin release
- [x] Sin evento de dominio nuevo
- [x] Tests de reparto, días hábiles, intents viejos y el camino del chat
- [x] Sin secreto ni backend paralelo
- [x] Código, CI, merge, deploy y activación quedan separados en el spec

## 3. Arquitectura

- Intent nuevo `project_management` → Planner.
- Si el usuario fijó otro agente del panel, ese agente conserva su persona y solo recibe una nota para no inventar cifras.
- Task type existente `project_planning`. No se toca la tabla de modelos ni el gateway.
- El calendario y el reparto de hitos son funciones puras. El chat las usa y, si alcanzan, no llama al modelo.
- Si no alcanzan, el modelo recibe el prompt de producto más el contexto operativo completo (RAG, tools y aprobaciones siguen en su sitio).

## 4. Entrega

- Implementación en la rama del PR.
- CI, merge, deploy y activación no se infieren de los tests locales.
