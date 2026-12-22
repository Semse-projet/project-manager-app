---
id: "ui.professional-quote-native"
title: "Cotizador profesional nativo (BuildOps)"
domain: "ui"
sdd_version: "2.0"
version: "1.0"
status: "DRAFT"
owner: "semse-core"
risk: "medium"
code_status: "IN_PROGRESS"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: ["SEMSE_PRO_QUOTE_ENABLED", "SEMSE_PRO_QUOTE_WRITES", "SEMSE_LOCAL_RESTORATION_ESTIMATE"]
production_evidence: []
related_files:
  - "apps/web/app/cotizador/profesional/route.ts"
  - "apps/web/app/(app)/buildops/restoration/page.tsx"
  - "apps/web/components/buildops/restoration/"
  - "apps/web/lib/restoration-estimate-screen.ts"
  - "apps/web/lib/pro-quote-access.ts"
  - "apps/web/app/api/semse/tools/restoration/"
  - "apps/api/src/modules/restoration-estimate/"
  - "packages/tools/src/core/restoration-service.ts"
related_tests:
  - "packages/tools/test/restoration-service.test.ts"
  - "packages/tools/test/restoration-plan-outcome.test.ts"
  - "apps/api/test/restoration-estimate-request.test.mjs"
  - "apps/api/test/scope-scan.test.mjs"
  - "apps/web/test/restoration-estimate-screen.test.mjs"
  - "apps/web/test/pro-quote-access.test.mjs"
related_endpoints:
  - "GET|HEAD /cotizador/profesional (web)"
  - "POST /v1/tools/restoration/estimate"
  - "POST /v1/tools/restoration/plans"
  - "POST /v1/tools/restoration/scan"
  - "POST /v1/buildops/projects/:id/source-documents"
related_events: []
related_agents: []
last_verified: "2026-12-22"
---

# Cotizador profesional nativo (BuildOps)

Desarrolla el recorrido profesional de `ui.two-quote-entrypoints` (PR #1330). SEMSEproject tiene exactamente dos recorridos de cotización: el del cliente (sin cambios) y este. El prototipo HTML (`packages/tools/demo`) y la ruta de laboratorio con iframe local quedan como referencia funcional; no son arquitectura de producción.

## 1. Problema y resultado

Un contratista recibe un alcance en PDF y necesita preparar su oferta: qué partidas entran, cuántas horas y días, con qué cuadrilla, cuánto cuesta y qué falta confirmar. Hoy lo hace en una hoja aparte. Resultado: desde la app sube el PDF (o pega las partidas), revisa lo leído, indica su cuadrilla y costos, y obtiene un borrador con rango de días y precio, su plan elegido comparado con la estimación de SEMSE, y una lista corta de pendientes con cómo resolverlos. Nada se publica, envía ni aprueba.

## 2. Alcance

Incluido:

1. Importar el alcance desde PDF (lectura en el servidor con OCR local) o CSV, conservando número de partida, página, descripción, cantidad, unidad, grupo y zona si existe. Cada partida queda revisable y editable; las dudas de lectura se marcan.
2. Estados por partida: incluida, excluida, pendiente. Las excluidas no suman; las pendientes se ven y no se convierten en cero. Sin rendimiento publicado, la actividad queda fuera del cálculo y aparece como pregunta. Las horas indicadas por el profesional son estimación referencial, nunca medición.
3. Costos internos: tarifa por persona, comida por persona y día, transporte por día.
4. Tres valores independientes: **jornadas del plan elegido** por el profesional, **estimación de SEMSE** (escenarios) y **tope de jornadas cobrables**. Cambiar el plan no altera la estimación y viceversa.
5. Simulación opcional de precio fijo por escenario (margen y riesgo del contratista). No altera la oferta ni el cobro diario.
6. Escenarios optimista, probable y conservador con días, horas-persona y costo.
7. Comparación de cuadrillas con las medidas disponibles: mismo alcance con una persona menos, la actual y una o dos más.
8. Plan diario por trabajador, zona, horas y secuencia (escenario probable), solo como consulta.
9. Mensajes cortos por pendiente: qué revisar y cómo resolverlo.
10. Guardar como borrador de BuildOps (estado `estimating`) solo con acción explícita y con escrituras habilitadas.

Fuera de alcance: checklist del supervisor, Time Tracker, memoria operativa y aprendizaje de rendimientos (integraciones posteriores, no se duplican aquí); envío de ofertas, cobros, contratos, obras activas o asignaciones; landing y Site (los mantiene otro agente según el contrato de la sección 6).

## 3. Roles, datos y límites

| Rol | Acceso |
| --- | --- |
| Visitante | `/cotizador/profesional` lo lleva a iniciar sesión y vuelve con su idioma. |
| Cliente | 403 informativo con enlace a su propio cotizador. Nunca ve costos, tarifas ni márgenes. |
| Profesional (rol PRO) | Calcula borradores en su tenant. Guarda solo si las escrituras están habilitadas. |

- El servidor decide rol y tenant con la identidad real de la sesión. No hay cuentas, puertos ni marcos de laboratorio en esta ruta.
- Costos internos (tarifas, comida, transporte, costo diario, margen) se muestran solo al profesional y **no se guardan** en el plan de BuildOps.
- Un documento solo se lee si su clave pertenece a la carpeta de evidencias del tenant del solicitante.
- Los PDF se leen en el servidor; las imágenes de página no salen del servidor.

## 4. Activación

| Variable | Efecto |
| --- | --- |
| `SEMSE_PRO_QUOTE_ENABLED=1` | Habilita en cualquier entorno la entrada, la pantalla y el cálculo (consulta). |
| `SEMSE_PRO_QUOTE_WRITES=1` | Además habilita subir y leer PDF, guardar el borrador y adjuntar documentos. Requiere la anterior. |
| `SEMSE_LOCAL_RESTORATION_ESTIMATE=1` | Atajo de desarrollo: ambas cosas, solo con `NODE_ENV` development o test. |

Sin variables, todo responde 404 y la entrada pública también (`HEAD` 404), de modo que la landing puede ocultar el botón.

## 5. Criterios de aceptación

1. Con 3 partidas ficticias (zócalo 160 LF incluido, drywall 35 LF pendiente de horas, 1,000 LF excluidos), tarifas 20/20/25, 8 h, comida 30, transporte 100: costo diario $710.
2. Con cobro $910, tope 4: plan de 4 jornadas → costo $2,840, cobro $3,640, margen $800; plan 5 → costo $3,550, cobro $3,640, margen $90; plan 6 → costo $4,260, margen −$620. Los escenarios de SEMSE son idénticos en los tres casos.
3. Precio fijo opcional: devuelve margen por escenario y no cambia la simulación diaria ni el plan.
4. Comparación de cuadrillas: para cada tamaño, días probable y conservador y costo; con alcance parcial lo indica.
5. Las partidas excluidas no suman; las pendientes siguen visibles y generan pregunta; ninguna cantidad faltante se vuelve cero.
6. Visitante → login → vuelve a la pantalla en su idioma (ES/EN). Cliente → 403 sin datos internos. Profesional → pantalla.
7. Con solo `SEMSE_PRO_QUOTE_ENABLED`: no hay subida, lectura de PDF, guardado ni adjuntos (API 404) y la pantalla lo explica.
8. Abrir, calcular o responder no guarda nada. Guardar exige título y datos completos y crea un borrador `estimating` sin costos internos.
9. Móvil (375 px) y escritorio: sin desbordes, entradas ≥16 px, botón principal al alcance, foco visible.
10. Sin regresiones en las pruebas existentes de tools, API y web.

## 6. Contrato para landing y Site

- Enlace profesional: `/cotizador/profesional?lang=es` o `?lang=en` (ruta relativa al dominio de la app).
- Comprobar disponibilidad con `HEAD /cotizador/profesional`: 204 activo, 404 inactivo. Si 404, mostrar el texto sin botón.
- La entrada del cliente no cambia.

## 7. Evidencia y pendientes

Se registran en `docs/reportes/` con el SHA probado. Pendiente de esta entrega: CI de la versión integrada, despliegue verificado y prueba en producción con un caso permitido.
