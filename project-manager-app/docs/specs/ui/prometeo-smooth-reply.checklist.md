---
type: checklist
feature: "Mostrar las respuestas de Prometeo sin el parpadeo del revelado falso"
spec: "docs/specs/ui/prometeo-smooth-reply.spec.md"
version: "2.0"
date: "2026-12-20"
---

# Checklist: aparición suave de las respuestas de Prometeo

## Requisitos

- [x] Cada escenario P1 es verificable
- [x] Scope y no-objetivos evitan ambigüedad
- [x] API/UI/agent contracts no se contradicen

## Seguridad

- [x] El HTML sigue saneado; no se usa `dangerouslySetInnerHTML`
- [x] No hay secretos ni PII en logs/evidencia
- [x] El contrato JSON autenticado no cambia

## Entrega

- [x] Tests, typecheck y lint aplicables pasan
- [ ] CI, merge, deploy y activación tienen evidencia separada
