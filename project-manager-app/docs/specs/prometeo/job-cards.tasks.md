---
type: tasks
feature: "Respuestas de obra en tarjetas con acciones"
domain: "prometeo"
plan: "docs/specs/prometeo/job-cards.plan.md"
version: "2.0"
status: "COMPLETE"
branch: "cursor/prometeo-job-cards-2606"
date: "2026-12-21"
---

# Tareas: tarjetas de obra

## Fase 0 — SDD y verdad

- [x] [T-001] Confirmar spec `APPROVED` por elección del propietario
- [x] [T-002] Registrar la base `cursor/prometeo-mobile-document-attach-4f20`
- [x] [T-003] Completar plan, análisis y checklist
- [x] [T-004] Releer HTML, acciones en línea y Tool Registry

## Fase 1 — Tests y contratos

- [x] [T-010] Tests de detección, marca de verificar y acciones con y sin confirmación
- [x] [T-011] Tests de fuente: web y móvil conservan tabla, tema, fila y chips
- [x] [T-012] Jest móvil de tarjeta, navegación, confirmación y modo obra

## Fase 2 — Datos y dominio

- [x] [T-020] Sin migración Prisma
- [x] [T-021] `detectPrometeoJobCards` sin llamada al modelo

## Fase 3 — API/BFF/UI

- [x] [T-030] Tarjetas web encima de la respuesta
- [x] [T-031] Tarjetas móviles con modo obra
- [x] [T-032] Catálogos ES/EN

## Fase 4 — Entrega

- [x] [T-040] Typecheck, unitarios y tests móviles
- [x] [T-041] PR borrador apilado, sin merge
