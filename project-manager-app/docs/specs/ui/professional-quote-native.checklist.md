# Checklist — Cotizador profesional nativo

- [ ] Spec, plan y tareas revisados por una persona
- [ ] Dos recorridos: cliente sin cambios; profesional sin iframe, localhost ni usuario ficticio
- [ ] Un solo motor y una sola fórmula del plan elegido
- [ ] Rol y tenant decididos en el servidor; documentos limitados al tenant
- [ ] Costos internos fuera del plan guardado
- [ ] Nada se guarda, envía ni aprueba sin acción explícita; consulta sin escrituras
- [ ] Desactivado por defecto; `HEAD /cotizador/profesional` 404 sin flag
- [ ] Pruebas nuevas rojas al romper la regla que cubren
- [ ] Regresiones existentes en verde
- [ ] Typecheck, lint, build, CI de la versión integrada
- [ ] Navegador: roles, ES/EN, 375 px y escritorio
- [ ] Despliegue verificado y caso permitido en producción antes de enlazar desde landing/Site
- [ ] Sin datos de clientes reales en el repositorio
