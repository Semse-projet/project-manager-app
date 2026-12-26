---
type: checklist
feature: "Unificar el panel y el Copilot en un solo Prometeo"
spec: "docs/specs/ui/prometeo-unified-surface.spec.md"
version: "2.0"
date: "2026-12-20"
---

# Checklist: un solo Prometeo

## Requisitos

- [ ] Cada escenario P1 es verificable
- [ ] Scope y no-objetivos evitan ambigüedad
- [ ] API/UI/agent contracts no se contradicen

## Seguridad

- [ ] Permisos se validan en backend
- [ ] Acciones mutantes siguen pidiendo confirmación y Tool Registry
- [ ] No hay secretos ni PII en logs/evidencia

## Entrega

- [ ] Tests, typecheck y lint aplicables pasan
- [ ] CI, merge, deploy y activación tienen evidencia separada
