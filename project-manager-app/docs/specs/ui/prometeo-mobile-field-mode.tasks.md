---
type: tasks
feature: "Modo obra en el chat móvil de Prometeo"
domain: "ui"
plan: "docs/specs/ui/prometeo-mobile-field-mode.plan.md"
version: "2.0"
status: "COMPLETE"
branch: "cursor/prometeo-field-mode-3cd5"
date: "2026-12-21"
---

# Tareas: modo obra en el chat móvil de Prometeo

## Fase 0 — SDD y verdad

- [x] [T-001] Confirmar spec `APPROVED` por elección del propietario
- [x] [T-002] Registrar SHA de la base `9888fd79`
- [x] [T-003] Completar plan, análisis y checklist
- [x] [T-004] Releer PrometeoScreen, catálogo, tema y persistencia local

## Fase 1 — Tests y contratos

- [x] [T-010] Tests de paleta, contraste, persistencia y catálogo
- [x] [T-011] Jest de interruptor, toques, cámara principal y dictado
- [x] [T-012] Conservar aserciones existentes de historial, adjuntos, PDF y confirmación

## Fase 2 — Datos y dominio

- [x] [T-020] Sin migración Prisma
- [x] [T-021] Preferencia local con AsyncStorage

## Fase 3 — API/BFF/UI

- [x] [T-030] Interruptor, estilos de modo obra y cámara principal
- [x] [T-031] Texto más grande y alto contraste en claro/oscuro
- [x] [T-032] Catálogo ES/EN

## Fase 4 — Entrega

- [x] [T-040] `pnpm typecheck` y tests móviles
- [ ] [T-041] PR borrador, sin merge
