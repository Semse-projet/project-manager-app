---
type: checklist
feature: "Historial de conversaciones guardadas de Prometeo"
spec: "docs/specs/prometeo/conversation-history.spec.md"
version: "2.0"
date: "2026-12-21"
---

# Checklist: historial de conversaciones guardadas

## Requisitos

- [x] Cada escenario P1 es verificable
- [x] Scope y no-objetivos evitan ambigüedad
- [x] API/UI/agent contracts no se contradicen

## Seguridad

- [x] Permisos se validan en backend
- [x] Tenant, org, ownership y resource scope están probados
- [x] Step-up/aprobación existe para acciones críticas (borrar pide confirmación; pagos sin cambio)
- [x] No hay secretos ni PII en logs/evidencia

## Datos y eventos

- [x] Migración es reproducible y compatible
- [x] Backfill, rollback o forward-fix están definidos (sin backfill; tabla aditiva)
- [x] Estado + outbox son atómicos cuando aplica (no aplica)
- [x] Consumers son idempotentes y replayables (no aplica)

## Evidencia y dinero

- [x] Evidencia no se confunde con aprobación automática
- [x] Payment Governance bloquea releases incompatibles (sin cambio de pagos)
- [x] Cálculos financieros excluyen fallos/reversals (no aplica)

## Entrega

- [x] Tests, build, typecheck y lint pasan
- [ ] CI, merge, deploy y activación tienen evidencia separada
