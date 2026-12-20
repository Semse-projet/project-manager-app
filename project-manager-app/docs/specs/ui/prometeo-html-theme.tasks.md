---
type: tasks
feature: "Adaptar las plantillas HTML de Prometeo al tema claro y oscuro"
domain: "ui"
plan: "docs/specs/ui/prometeo-html-theme.plan.md"
version: "2.0"
status: "COMPLETE"
branch: "cursor/prometeo-html-theme-1378"
date: "2026-12-20"
---

# Tareas: plantillas HTML de Prometeo según el tema

## Fase 0 — SDD y verdad

- [x] [T-001] Confirmar spec `APPROVED` e indexado
- [x] [T-002] Registrar SHA de la rama base `0b348ca1`
- [x] [T-003] Completar plan, análisis y checklist
- [x] [T-004] Confirmar que API, PDF y copia deben conservar el HTML claro

## Fase 1 — Tests y contratos

- [x] [T-010] Escribir tests de mapeo de tema y de no-regresión de estilos de producto
- [x] [T-011] [P] Confirmar que PDF y copia no cambian
- [x] [T-013] Confirmar que el fallo inicial demuestra el gap

## Fase 3 — UI

- [x] [T-030] Mapear colores y fuente al pintar `AssistantReply`
- [x] [T-031] CSS acotado para tablas, listas, encabezados, `<pre>` y callouts
- [x] [T-032] Conservar MarkdownLite para respuestas que no son HTML

## Fase 4 — Validación

- [x] [T-040] Typecheck y tests unitarios
- [x] [T-041] Capturas claro/oscuro si el entorno lo permite
- [ ] [T-042] PR borrador contra `cursor/unify-prometeo-chat-8a25`, sin merge
