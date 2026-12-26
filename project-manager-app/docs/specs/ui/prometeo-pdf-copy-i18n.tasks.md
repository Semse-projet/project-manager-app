---
type: tasks
feature: "Arreglar tablas, hora local y nombre en el PDF, copia enriquecida y textos bilingües"
domain: "ui"
plan: "docs/specs/ui/prometeo-pdf-copy-i18n.plan.md"
version: "2.0"
status: "COMPLETE"
branch: "cursor/prometeo-pdf-copy-i18n-019c"
date: "2026-12-20"
---

# Tareas: PDF, copia enriquecida y textos bilingües de Prometeo

## Fase 0 — SDD y verdad

- [x] [T-001] Confirmar spec `APPROVED` e indexado
- [x] [T-002] Registrar SHA de la rama base `6a53c9d6`
- [x] [T-003] Completar plan, análisis y checklist
- [x] [T-004] Releer PDF, copia, catálogo, web y móvil en el código apilado actual

## Fase 1 — Tests y contratos

- [x] [T-010] Escribir tests de tablas en el PDF, hora local, nombre, archivo, copia HTML y textos bilingües
- [x] [T-011] [P] Actualizar tests de formato canónico y de la fila de acciones
- [x] [T-013] Confirmar que el fallo inicial demuestra el gap

## Fase 3 — UI

- [x] [T-030] Pasar al PDF el cuerpo original y conservar tablas reales
- [x] [T-031] Hora local etiquetada, nombre de cuenta y nombre de archivo con fecha
- [x] [T-032] Copia de email con `ClipboardItem`
- [x] [T-033] Textos de UI del chat web en el catálogo ES/EN

## Fase 4 — Validación

- [x] [T-040] Typecheck y tests unitarios
- [x] [T-041] PDF de muestra con tabla
- [ ] [T-042] PR borrador contra `cursor/prometeo-smooth-reply-89af`, sin merge
