---
type: checklist
feature: "Arreglar tablas, hora local y nombre en el PDF, copia enriquecida y textos bilingües"
spec: "docs/specs/ui/prometeo-pdf-copy-i18n.spec.md"
version: "2.0"
date: "2026-12-20"
---

# Checklist: PDF, copia enriquecida y textos bilingües de Prometeo

## Requisitos

- [x] Cada escenario P1 es verificable
- [x] Scope y no-objetivos evitan ambigüedad
- [x] API/UI/agent contracts no se contradicen

## Seguridad

- [x] El HTML de copia sigue saliendo del formato canónico saneado
- [x] El nombre de cuenta solo se toma de la sesión actual
- [x] No hay secretos ni PII en logs/evidencia
- [x] El contrato JSON autenticado no cambia

## Entrega

- [x] Tests, typecheck y lint aplicables pasan
- [ ] CI, merge, deploy y activación tienen evidencia separada
