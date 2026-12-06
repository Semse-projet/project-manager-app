# Reporte G6 P3 — Corrección de términos y privacidad públicos

Fecha: 2026-12-06. Aprobación del propietario: opción «Solo arreglar términos (P3)», 13:05 UTC.
Propuesta en Drive: G6 (1DrRYG53WBXKXCDRLzsLfK4a7V_2CuR7ddPJq_ODfYuA).

## Motivo

`/terms` en producción (main a01becfe) prometía un «sistema de escrow para protección de
pagos», depósito en escrow por hito, comisión por transacción y aprobación automática de
hitos, y nombraba como contraparte a «SEMSE Project LLC». Pagos/escrow están fuera del
piloto (G0, D4) y los documentos jurídicos (M11, índice jurídico v1.1) prohíben prometerlos.
El nombre legal según Sunbiz es SEMSEPROJET L.L.C. (L25000413368); el cambio de nombre
está en borrador sin firmar. `/privacy` no cubría horas, tareas, partes diarios ni la
ubicación del trabajador usada por la geocerca (G0: ubicación = dato personal).

## Aclaración del propietario (13:16 UTC)

Hay dos flujos de dinero distintos:
- Cliente que contrata a un profesional en el marketplace: puede pagar por escrow.
- Empresa que paga a su trabajador: es otro flujo, fuera del escrow. Va por cheque, banco, Zelle, Cash App o efectivo.

Por eso el escrow del marketplace se mantiene en los términos y no se niega. Se dejó claro que no aplica a los pagos de una empresa a sus trabajadores.

## Cambios (solo texto)

- Términos:
  - Contraparte con el nombre legal: SEMSEPROJET L.L.C., que opera como SEMSE Project.
  - El servicio incluye las herramientas de operación en campo.
  - Nueva cláusula 4.6: SEMSE no paga salarios ni honorarios, no retiene ni custodia esos fondos y no interviene en ellos. Cada empresa paga a sus trabajadores por sus propios medios y responde de sus obligaciones laborales y fiscales. Las horas y los partes diarios no son nómina ni orden de pago.
  - Fecha: 6-12-2026.
- Privacidad:
  - Añade los datos de operación en campo y la ubicación de obra.
  - Añade la ubicación del trabajador, opcional, con aceptación expresa y revocable.
  - La empresa ve solo los datos de su organización.
  - SEMSE no registra los pagos de la empresa a sus trabajadores.
  - Las menciones a pagos por escrow del marketplace se mantienen.

## Límites

- Este texto no lo ha revisado un abogado. Queda pendiente de esa revisión (G6 P4). Los documentos jurídicos (M11, índice v1.1) marcan como asunto de dictamen la promesa de escrow y las comisiones del marketplace.
- No hay registro de que los usuarios acepten los términos: solo existe `ContributorTermsVersion`.
- Validación: eslint de los 2 archivos OK. No se fusiona sin autorización aparte.
