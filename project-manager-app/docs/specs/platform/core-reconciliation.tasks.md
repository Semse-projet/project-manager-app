# Tareas — reconciliación Core

- [x] T01. Reconocer autorización y fijar commit base/Railway.
- [x] T02. Rama aislada; registrar spec y plan antes de código.
- [x] T03. Regresiones y correcciones de privacidad y Agro.
- [x] T04. Reconciliar authorization/entrypoints de pagos y estados durables.
- [x] T05. Persistir aprobación de identidad con atestación exigible.
- [x] T06. Consolidar controles de Evidence y compatibilidad Labor.
- [x] T07. Corregir gates/webhooks Live y build Web.
- [x] T08. Ejecutar validaciones locales, revisar diff y registrar resultados y límites.
- [ ] T09. Entregar cambios revisables; identificar bloqueos de R0/producción.

T09: reporte y rama local preparados; publicación remota bloqueada por ausencia de credenciales en Git y HTTP 403 de la conexión GitHub. Se entrega un parche aplicable; PR y CI permanecen abiertos.

Las casillas representan trabajo observado en esta rama; no representan CI, merge, deploy ni activación.

La aceptación transaccional de pagos, tiempo e identidad exige el nuevo test de PostgreSQL en CI. La continuidad de colas antiguas sin propietario requiere recuperación supervisada; no se reasignan ni eliminan.
