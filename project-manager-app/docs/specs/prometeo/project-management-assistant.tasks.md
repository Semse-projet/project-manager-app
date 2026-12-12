---
type: tasks
feature: "Prometeo gestión de proyectos"
domain: "prometeo"
plan: "docs/specs/prometeo/project-management-assistant.plan.md"
version: "2.0"
status: "DONE"
branch: "cursor/prometeo-gestion-proyectos-b12f"
date: "2026-12-11"
---

# Tareas: Prometeo gestión de proyectos

## Fase 0 — SDD

- [x] [T-001] Spec, plan, tasks y checklist del intent `project_management`
- [x] [T-002] Sin migración ni flag

## Fase 1 — Tests

- [x] [T-010] Días hábiles, reparto 20-30 / 10-15, tabla, riesgos, confirmación, email sin emoji, título ≤ 50, priorización e intake en dos turnos
- [x] [T-011] El intent no pisa estimado, mensaje genérico, agenda, evidencia ni «liberar pago»
- [x] [T-012] El chat responde en `report` sin llamar al modelo

## Fase 2 — Implementación

- [x] [T-020] Prompt y planner en `orchestrator/project-management/`
- [x] [T-021] Cableado en el orquestador, el router de capacidades y el chat
- [x] [T-022] Copy en español de PrometeoScreen

## Fase 3 — Verificación

- [x] [T-030] Tests unitarios del planner, del orquestador y del chat
- [ ] [T-031] CI del PR
- [ ] [T-032] Deploy y activación, fuera de este cambio
