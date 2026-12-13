# Inicio de obra — plan

[Spec canónico](job-start-payment-flows.spec.md)

1. Confirmar modelo actual Job/Contract/PaymentEscrow/PaymentTxn/Milestone y permisos.
2. A: regla pura compartida, recurso de lectura, verificación bajo bloqueo, BFF y Worker; validaciones locales de UI.
3. B: migración y persistencia firmada tras aprobación separada; flag apagado, casos 1–6. Extensiones 7–15 por su dominio.
