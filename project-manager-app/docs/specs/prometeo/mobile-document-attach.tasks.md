---
type: tasks
feature: "Adjuntar PDF, planos y Office en el chat móvil de Prometeo"
domain: "prometeo"
plan: "docs/specs/prometeo/mobile-document-attach.plan.md"
version: "2.0"
status: "COMPLETE"
branch: "cursor/prometeo-mobile-document-attach-4f20"
date: "2026-12-21"
---

# Tareas: adjuntar documentos en el móvil

## Fase 0 — SDD y verdad

- [x] [T-001] Confirmar spec `APPROVED` por elección del propietario
- [x] [T-002] Registrar SHA de la base `b026a00f`
- [x] [T-003] Completar plan, análisis y checklist
- [x] [T-004] Releer adjuntos web, presign móvil y lectura de planos

## Fase 1 — Tests y contratos

- [x] [T-010] Tests de validación compartida: PDF, Office, límites y rechazo
- [x] [T-011] Tests de fuente: selector, chips y envelope móvil
- [x] [T-012] Jest móvil de elegir, mostrar, quitar y enviar un documento

## Fase 2 — Datos y dominio

- [x] [T-020] Sin migración Prisma
- [x] [T-021] Clasificar `document` y subir Office como `application/octet-stream`

## Fase 3 — API/BFF/UI

- [x] [T-030] Selector de documentos en el chat móvil
- [x] [T-031] Chips con nombre, tipo y quitar; modo obra
- [x] [T-032] Catálogo ES/EN y config nativa

## Fase 4 — Entrega

- [x] [T-040] `pnpm typecheck`, unitarios y tests móviles
- [ ] [T-041] PR borrador, sin merge
