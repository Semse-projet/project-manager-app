---
type: checklist
feature: "Adaptar las plantillas HTML de Prometeo al tema claro y oscuro"
spec: "docs/specs/ui/prometeo-html-theme.spec.md"
version: "2.0"
date: "2026-12-20"
---

# Checklist: plantillas HTML de Prometeo según el tema

## Requisitos

- [x] Cada escenario P1 es verificable
- [x] Scope y no-objetivos evitan ambigüedad
- [x] API/UI/agent contracts no se contradicen

## Seguridad

- [x] El HTML sigue saneado; no se usa `dangerouslySetInnerHTML`
- [x] No hay secretos ni PII en logs/evidencia

## Entrega

- [x] Tests, typecheck y lint aplicables pasan
- [ ] CI, merge, deploy y activación tienen evidencia separada
