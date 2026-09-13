# Checklist — reconciliación Core

- [x] Spec/plan derivados del paquete autorizado y contratos existentes.
- [x] Sin afirmaciones de paridad de imágenes CLI o DB no inspeccionada.
- [x] Pruebas de acceso con mismo rol y recurso ajeno.
- [x] Ningún override/fallback cloud para solicitud restringida en las pruebas del gateway/orquestador.
- [x] Firma fallida no deja identidad final verificada en las regresiones locales.
- [x] Entradas de release convergen y respetan estados pendientes/errores.
- [ ] Concurrencia económica e identidad verificadas con PostgreSQL real en CI.
- [x] Evidence/Labor preservan registros existentes y aplican scope/replay en las regresiones locales.
- [x] Live respeta gate/canary y firma de webhook en HTTP local real.
- [x] Build y regresiones ejecutados, límites registrados.
- [x] Diff revisado sin secretos ni cambios productivos incidentales.
- [ ] PR/rama y reporte con estados de entrega independientes.
