---
type: checklist
feature: "Respuestas de obra en tarjetas con acciones"
spec: "docs/specs/prometeo/job-cards.spec.md"
version: "2.0"
date: "2026-12-21"
---

# Checklist: tarjetas de obra

## Requisitos

- [x] Cada escenario P1 es verificable
- [x] Scope y no-objetivos evitan ambigüedad
- [x] API/UI/agent contracts no se contradicen

## Seguridad

- [x] Permisos se validan en backend al invocar la herramienta
- [x] Tenant, org, ownership y resource scope están probados (sin lectura nueva)
- [x] Step-up/aprobación existe para acciones críticas
- [x] No hay secretos ni PII en logs/evidencia

## Datos y eventos

- [x] Migración es reproducible y compatible (no aplica)
- [x] Backfill, rollback o forward-fix están definidos (no aplica)
- [x] Estado + outbox son atómicos cuando aplica (no aplica)
- [x] Consumers son idempotentes y replayables (no aplica)

## Evidencia y dinero

- [x] Evidencia no se confunde con aprobación automática
- [x] Payment Governance bloquea releases incompatibles (el botón solo propone y exige confirmación)
- [x] Cálculos financieros excluyen fallos/reversals (no se calculan cifras nuevas)

## Entrega

- [x] Tests, build, typecheck y lint pasan en lo ejecutado en esta sesión
- [ ] CI, merge, deploy y activación tienen evidencia separada
