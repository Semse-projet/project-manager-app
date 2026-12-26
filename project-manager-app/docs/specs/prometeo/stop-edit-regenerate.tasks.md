---
type: tasks
feature: "Detener, editar y regenerar en el chat de Prometeo"
domain: "prometeo"
plan: "docs/specs/prometeo/stop-edit-regenerate.plan.md"
version: "2.0"
status: "COMPLETE"
branch: "cursor/prometeo-stop-edit-regenerate-ee62"
date: "2026-12-21"
---

# Tareas: detener, editar y regenerar

## Fase 0 — SDD y verdad

- [x] [T-001] Confirmar spec `APPROVED` por elección del propietario
- [x] [T-002] Registrar SHA de la base `664e850c`
- [x] [T-003] Completar plan, análisis y checklist
- [x] [T-004] Releer envío, Regenerar, historial guardado y modo obra

## Fase 1 — Tests y contratos

- [x] [T-010] Tests de recorte del hilo, aborto y reescritura del historial
- [x] [T-011] Tests de fuente: Detener, Editar y Regenerar en web y móvil
- [x] [T-012] Jest móvil de Detener, Editar y Regenerar

## Fase 2 — Datos y dominio

- [x] [T-020] Sin migración Prisma
- [x] [T-021] `replaceStoredHistory` reescribe solo la conversación del usuario y tenant

## Fase 3 — API/BFF/UI

- [x] [T-030] Detener, Editar y Regenerar en web
- [x] [T-031] Detener, Editar y Regenerar en móvil con modo obra
- [x] [T-032] Catálogos ES/EN

## Fase 4 — Entrega

- [x] [T-040] `pnpm typecheck`, unitarios y tests móviles
- [ ] [T-041] PR borrador, sin merge
