---
id: "platform.core-reconciliation"
title: "Reconciliación de controles Core tras auditoría GitHub/Railway"
domain: "platform"
sdd_version: "2.0"
version: "1.0"
status: "IMPLEMENTED"
owner: "semse-core"
risk: "critical"
code_status: "COMPLETE"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - apps/api/src/modules/payments/payments.service.ts
  - apps/api/src/modules/evidence/evidence.repository.ts
  - apps/api/src/modules/users/users.service.ts
  - apps/api/src/modules/ai-models/gateway/ai-model-gateway.service.ts
related_tests:
  - apps/api/test/ai-model-router-privacy.test.ts
  - apps/api/test/agro-farm.service.test.ts
  - apps/api/test/ai-model-gateway-privacy.test.ts
  - apps/api/test/auth-session-reconciliation.test.ts
  - apps/api/test/payments-reconciliation.test.ts
  - apps/api/test/identity-reconciliation.test.ts
  - apps/api/test/evidence-reconciliation.test.ts
  - apps/api/test/labor-reconciliation.test.ts
  - apps/api/test/live-reconciliation.test.ts
  - apps/api/test/core-reconciliation-integration.test.ts
  - tests/unit/tracker-local-store.test.ts
  - tests/unit/release-schema-contract.test.mjs
related_endpoints:
  - v1/payments/release
  - v1/milestones/:milestoneId/escrow/release
related_events: []
related_agents: []
last_verified: "2026-09-13"
---

# Reconciliación Core

Autorización: el propietario solicitó «ejecuta la reconciliacion» después de recibir el paquete R0–R6 el 11 de septiembre de 2026. Este contrato concreta esa autorización; no acredita CI, despliegue ni activación. Base: edfc19ef015d027d02d65f5766a12f0edf9ae158.

Actualización 2026-09-13: incorporado main hasta 68f27f8aac2a8c7f73e4a38e12da7e3e3db506a9, incluidas las correcciones P0, lockfile y arranque aportadas por otras ramas. COMPLETE describe el código de este alcance; la aceptación con PostgreSQL y la entrega productiva siguen separadas. Evidencias y límites: docs/reportes/2026-09-13_reconciliacion_core_ejecucion.md.

## Problema y alcance

Los entrypoints de pagos/evidencia/tiempo no aplican los mismos controles, la aprobación de identidad precede a la firma y el gateway pierde privacidad al invocar al orquestador. Se corrigen contratos existentes respetando DOMAIN_INVARIANTS, api/payments, api/evidence, core/identity-attestation, labor/time-tracking-consolidation, prometeo/model-gateway-unification y prometeo/live-sessions.

R0 obtiene procedencia/DB/recuperación. R1 corrige acceso por recurso. R2 converge liberación de pagos. R3 cierra aprobación/firma y privacidad. R4 converge escritores. R5 verifica build y entrega. R6 corrige gates de Live y define compatibilidad de verticales. Herramientas eléctricas nuevas, ledger F5, cambio de proveedor y migraciones destructivas no forman parte de estas correcciones.

## Reglas y aceptación

- CLIENT dueño u OPS_ADMIN del tenant pueden leer/controlar financials; PRO asignado no adquiere ese permiso por su rol. El contexto se deriva de sesión y recurso, nunca de datos de cliente.
- Toda liberación aplica firma de contrato, aprobación, evidencia, disputa, cambios y waivers aplicables, saldo y destinatario. Todos los entrypoints delegan en el mismo comando.
- Reserva antes de proveedor; estados pendientes, errores ambiguos y mocks no producen afirmaciones de liquidación. Los reintentos no duplican efectos; el importe reservado queda acotado por escrow y milestone.
- La identidad final y su atestación exigible se guardan juntas. Fallar la firma no guarda una aprobación final. No se publican claves privadas.
- privacyCritical/local-only/sensitive/restricted prohíben proveedores cloud incluso con override o fallback. Comprobar el adaptador invocado, no solo el router.
- Evidence conserva scope/ownership/outbox; Labor conserva autoridad, replay e historial. Adaptadores de compatibilidad no debilitan reglas.
- Live desactivado no emite tokens ni crea/transiciona sesiones. Canary aplica por tenant. Webhooks verifican bytes originales y firma inválida produce 401, no excepción no controlada.
- No se declara éxito de un build/CI o flujo productivo sin ejecutarlo y observarlo. Un bloqueo de producción no impide preparar y probar código aislado.

## Datos, eventos y recuperación

No se planifica modificación de schema en estas correcciones; reutilizar transacciones y modelos existentes. Si aparece necesidad de cambiar schema, registrar el plan antes de hacerlo. Conservar los eventos catalogados; no emitir payment.released para PENDING/FAILED. Los eventos posteriores a commit se distinguen del estado durable y se documentan sus límites.

privacyCritical: true para el subpaquete IA. auditLog: true para cambios críticos existentes. sse: conservar streams y emitir resultados confirmados. fsmTransicion: no inventar nuevas aristas del negocio. paymentGovernance: obligatoria en toda liberación.

Rollback de código mediante revert del lote revisado; no implica revert de datos ni autoriza limpieza. Despliegue productivo condicionado a procedencia, DB, recuperación y pruebas; no mezclar esos estados con implementación local.
