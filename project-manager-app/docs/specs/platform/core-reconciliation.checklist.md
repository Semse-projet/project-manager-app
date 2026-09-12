# Checklist — reconciliación Core

- [x] Spec/plan derivados del paquete autorizado y contratos existentes.
- [x] Sin afirmaciones de paridad de imágenes CLI o DB no inspeccionada.
- [ ] Pruebas de acceso con mismo rol y recurso ajeno.
- [ ] Ningún override/fallback cloud para solicitud restringida.
- [ ] Firma fallida no deja identidad final verificada.
- [ ] Entradas de release convergen y respetan estados pendientes/errores.
- [ ] Reintentos y concurrencia no duplican efectos económicos.
- [ ] Evidence/Labor preservan historial, scope y replay.
- [ ] Live respeta gate/canary y firma de webhook.
- [ ] Build y regresiones ejecutados, límites registrados.
- [ ] Diff revisado sin secretos ni cambios productivos incidentales.
- [ ] PR/rama y reporte con estados de entrega independientes.
