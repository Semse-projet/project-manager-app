---
type: checklist
feature: "Adjuntar PDF, planos y Office en el chat móvil de Prometeo"
spec: "docs/specs/prometeo/mobile-document-attach.spec.md"
version: "2.0"
date: "2026-12-21"
---

# Checklist: adjuntar documentos en el móvil

## Requisitos

- [x] Cada escenario P1 es verificable
- [x] Scope y no-objetivos evitan ambigüedad
- [x] API/UI/agent contracts no se contradicen

## Seguridad

- [x] Permisos se validan en backend
- [x] Tenant, org, ownership y resource scope están definidos para el presign y el chat
- [x] Step-up/aprobación existe para acciones críticas
- [x] No hay secretos ni PII en logs/evidencia

## Datos y eventos

- [x] Migración es reproducible y compatible (no aplica)
- [x] Backfill, rollback o forward-fix están definidos (no aplica)
- [x] Estado + outbox son atómicos cuando aplica (no aplica)
- [x] Consumers son idempotentes y replayables (no aplica)

## Evidencia y dinero

- [x] Evidencia no se confunde con aprobación automática
- [x] Payment Governance bloquea releases incompatibles (sin cambio de pagos)
- [x] Cálculos financieros excluyen fallos/reversals (no aplica)

## Entrega

- [x] Tests, build, typecheck y lint pasan
- [ ] CI, merge, deploy y activación tienen evidencia separada
