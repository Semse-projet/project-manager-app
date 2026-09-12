# Plan — reconciliación Core

1. Fijar main y deployments; rama aislada y pnpm 10.33.0. Leer contratos antes de cambiar código.
2. Escribir regresiones con las clases reales y dependencias controladas para acceso ajeno, privacidad/override, atestación fallida, pago pendiente e intentos repetidos.
3. Reutilizar policies existentes. Converger pagos en PaymentsService y el evaluador extendido; hacer que los entrypoints transporten contexto.
4. Corregir transacciones y estados antes de retirar escritores; mantener contratos de lectura compatibles.
5. Corregir gates/webhooks Live y build Web sin activar funciones ni cambiar configuración productiva.
6. Build, tests relevantes, contrato Prisma estático, validator SDD y revisión de diff. Registrar límites de pruebas de DB/device/proveedores.
7. Entregar rama/PR revisable con evidencias por lote. No declarar R0 ni activación completados sin fuentes.

No hay cambios de schema previstos. La consolidación de ResourceScope se realiza mediante políticas y adapters sobre recursos existentes; preservar semántica Agro. La implementación de nueva media nativa y herramientas eléctricas requiere su validación propia y no se declara cerrada por corregir los controles.
