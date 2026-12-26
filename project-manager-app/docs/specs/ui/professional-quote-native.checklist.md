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

## Verificación del 23-dic-2026 (SHA `0a2d72b8ee00596a5db3a8ce100bce7029895354`)

No se marca ninguna casilla sin repetir la prueba completa. Estado por puerta:

| Puerta | Estado el 23-dic |
| --- | --- |
| Regresiones existentes | herramientas previas 97/97; API previa 7/7; raíz con 27 fallos en 6 archivos que esta rama no toca (por confirmar en CI) |
| Pruebas nuevas | herramientas 199/199, web 33/33, API sin base 56/56 |
| Typecheck y lint | web y API sin errores; compilación de producción pendiente |
| Base real, navegador, ES/EN, 375 px | bloqueado por RAM; pasó el 22-dic, sin repetir |
| Revisión humana, CI, despliegue | pendientes |

## Verificación del 24-dic-2026 (código `0a2d72b8`)

| Puerta | Estado el 24-dic |
| --- | --- |
| Base de datos real aislada | 3 de 3, en el segundo intento |
| Suite general de la raíz | sin fallos en el CI de Linux sobre `main`; el CI de esta rama está pendiente |
| Compilación de producción, navegador, ES/EN, 375 px | siguen bloqueados por RAM |
| OCR con Tesseract y PDF real | nunca ejecutado |
| Revisión humana, CI de la rama, despliegue | pendientes |
