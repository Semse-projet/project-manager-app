---
type: tasks
feature: "Mostrar las respuestas de Prometeo sin el parpadeo del revelado falso"
domain: "ui"
plan: "docs/specs/ui/prometeo-smooth-reply.plan.md"
version: "2.0"
status: "COMPLETE"
branch: "cursor/prometeo-smooth-reply-89af"
date: "2026-12-20"
---

# Tareas: aparición suave de las respuestas de Prometeo

## Fase 0 — SDD y verdad

- [x] [T-001] Confirmar spec `APPROVED` e indexado
- [x] [T-002] Registrar SHA de la rama base `a8f7cc79`
- [x] [T-003] Completar plan, análisis y checklist
- [x] [T-004] Releer API, gateway, BFF, web y móvil: el streaming real no es seguro en este corte

## Fase 1 — Tests y contratos

- [x] [T-010] Escribir tests de aparición completa, ausencia de revelado falso y autoscroll
- [x] [T-011] [P] Actualizar tests de formato canónico y de la fila de acciones
- [x] [T-013] Confirmar que el fallo inicial demuestra el gap

## Fase 3 — UI

- [x] [T-030] Quitar el revelado por fotograma y pintar la respuesta completa
- [x] [T-031] Añadir fundido/deslizamiento corto y respetar `prefers-reduced-motion`
- [x] [T-032] Quitar el bucle de scroll por fotograma y conservar el autoscroll con tope al subir
- [x] [T-033] Dejar API, BFF y móvil en el contrato JSON actual

## Fase 4 — Validación

- [x] [T-040] Typecheck y tests unitarios
- [x] [T-041] Capturas del chat si el entorno lo permite
- [ ] [T-042] PR borrador contra `cursor/prometeo-reply-actions-1a35`, sin merge
