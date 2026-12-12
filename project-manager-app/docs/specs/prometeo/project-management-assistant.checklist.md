---
type: checklist
feature: "Prometeo gestión de proyectos"
spec: "docs/specs/prometeo/project-management-assistant.spec.md"
version: "2.0"
date: "2026-12-11"
---

# Checklist: Prometeo gestión de proyectos

## Requisitos

- [x] El escenario P1 (tabla, 3 riesgos, confirmación, siguiente paso) es verificable sin modelo
- [x] Estimados, agenda, mensajes genéricos y liberar pago quedan fuera
- [x] El contrato del chat no agrega campos

## Seguridad

- [x] Sigue el permiso `agents:run:create`
- [x] El contexto sale del actor autenticado; no hay query nueva
- [x] No hay release de escrow
- [x] El log sintético no agrega secretos

## Datos y eventos

- [x] Sin migración
- [x] Sin evento de dominio nuevo
- [x] Sin escritura de hitos

## Evidencia y dinero

- [x] El mensaje de cobro dice que no mueve pagos
- [x] El escrow retenido no se presenta como listo para liberar
- [x] Los montos del cronograma cierran al centavo y salen del monto que dio el usuario

## Entrega

- [x] Tests del planner, del orquestador y del chat
- [ ] CI, merge, deploy y activación se registran cuando existan, no desde esta sesión
