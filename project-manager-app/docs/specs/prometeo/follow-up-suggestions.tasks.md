---
type: tasks
feature: "Sugerencias de seguimiento después de cada respuesta de Prometeo"
domain: "prometeo"
plan: "docs/specs/prometeo/follow-up-suggestions.plan.md"
version: "2.0"
status: "COMPLETE"
branch: "cursor/prometeo-follow-up-suggestions-e794"
date: "2026-12-21"
---

# Tareas: sugerencias de seguimiento

## Fase 0 — SDD y verdad

- [x] [T-001] Confirmar spec `APPROVED` por elección del propietario
- [x] [T-002] Registrar SHA de la base `887dd01e`
- [x] [T-003] Completar plan, análisis y checklist
- [x] [T-004] Releer chips iniciales, fila de acciones y modo obra

## Fase 1 — Tests y contratos

- [x] [T-010] Tests de selección determinista, 2–3 chips, ES/EN y casos ocultos
- [x] [T-011] Tests de fuente: web y móvil llenan el campo y no envían
- [x] [T-012] Jest móvil de chips tras respuesta, error y modo obra

## Fase 2 — Datos y dominio

- [x] [T-020] Sin migración Prisma
- [x] [T-021] Extender `prometeo-suggestions` sin llamada al modelo

## Fase 3 — API/BFF/UI

- [x] [T-030] Chips web debajo de la fila de acciones
- [x] [T-031] Chips móviles con tamaño de modo obra
- [x] [T-032] Catálogos ES/EN

## Fase 4 — Entrega

- [x] [T-040] `pnpm typecheck`, unitarios y tests móviles
- [x] [T-041] PR borrador, sin merge
