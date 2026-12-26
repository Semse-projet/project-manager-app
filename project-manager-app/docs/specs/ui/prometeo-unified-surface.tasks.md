---
type: tasks
feature: "Unificar el panel y el Copilot en un solo Prometeo"
domain: "ui"
plan: "docs/specs/ui/prometeo-unified-surface.plan.md"
version: "2.0"
status: "COMPLETE"
branch: "cursor/unify-prometeo-chat-8a25"
date: "2026-12-20"
---

# Tareas: un solo Prometeo

## Fase 0 — SDD y verdad

- [x] [T-001] Confirmar spec `APPROVED` e indexado
- [x] [T-002] Registrar SHA Git `0eb88360`
- [x] [T-003] Completar plan, análisis y checklist
- [x] [T-004] Confirmar las dos superficies y sus funciones

## Fase 1 — Tests y contratos

- [x] [T-010] Escribir tests de un solo montaje, tema y funciones conservadas
- [x] [T-011] [P] Actualizar tests de fuente del widget y del panel
- [x] [T-013] Confirmar que el fallo inicial demuestra el gap

## Fase 3 — UI

- [x] [T-030] Unificar entrada y chat
- [x] [T-031] Aplicar tokens de tema
- [x] [T-032] Catalogar textos es/en
- [x] [T-033] Conservar Copilot: contexto, acciones rápidas, misión, mascota, Cronos

## Fase 4 — Validación

- [x] [T-040] Typecheck y tests unitarios de Prometeo
- [x] [T-041] Verificación en navegador claro/oscuro si el entorno lo permite
- [ ] [T-042] PR borrador, sin merge
