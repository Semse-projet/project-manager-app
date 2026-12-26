---
type: tasks
feature: "Rehacer el chat móvil de Prometeo: burbujas, campo abajo e historial"
domain: "ui"
plan: "docs/specs/ui/prometeo-mobile-chat.plan.md"
version: "2.0"
status: "COMPLETE"
branch: "cursor/prometeo-mobile-chat-da3a"
date: "2026-12-21"
---

# Tareas: chat móvil nativo de Prometeo

## Fase 0 — SDD y verdad

- [x] [T-001] Confirmar spec `APPROVED` por elección del propietario
- [x] [T-002] Registrar SHA de `origin/main` `0d0529a8`
- [x] [T-003] Completar plan, análisis y checklist
- [x] [T-004] Releer PrometeoScreen, API móvil, chat web e historial

## Fase 1 — Tests y contratos

- [x] [T-010] Tests de historial, catálogo y contrato de la pantalla
- [x] [T-011] Jest de burbujas, compositor, threadId e history
- [x] [T-012] Conservar aserciones existentes de dictado, PDF, picker y continuación

## Fase 2 — Datos y dominio

- [x] [T-020] Sin migración Prisma
- [x] [T-021] Helper compartido de historial con los topes del schema

## Fase 3 — API/BFF/UI

- [x] [T-030] `chatWithPrometeo` envía `history`, `threadId` y `attachments`
- [x] [T-031] Layout de chat, burbujas, compositor, catálogo y menú Copiar como
- [x] [T-032] Render de tablas HTML y estilos de plantilla
- [x] [T-033] Adjuntos de cámara y galería con el presign existente

## Fase 4 — Entrega

- [x] [T-040] `pnpm typecheck` y `pnpm test:unit`
- [ ] [T-041] PR borrador, sin merge
