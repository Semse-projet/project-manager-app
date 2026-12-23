---
id: "ui.professional-quote-native"
title: "Cotizador profesional nativo (BuildOps)"
domain: "ui"
sdd_version: "2.0"
version: "1.1"
status: "REVIEW"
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
  - "packages/tools/src/core/restoration-schedule.ts"
  - "packages/tools/src/core/restoration-crew.ts"
  - "docs/specs/ui/two-quote-entrypoints.spec.md"
related_tests:
  - "packages/tools/test/restoration-service.test.ts"
  - "packages/tools/test/restoration-plan-outcome.test.ts"
  - "packages/tools/test/restoration-sequence.test.ts"
  - "packages/tools/test/restoration-crew.test.ts"
  - "apps/api/test/restoration-quote-integration.test.ts"
  - "apps/web/test/app-role.test.mjs"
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

Desarrolla el recorrido profesional de `ui.two-quote-entrypoints` (PR #1330, versión 1.0 en `0523b64f`). Esa spec manda sobre roles, entradas y secuencia de publicación; esta detalla la pantalla, el cálculo y la activación. La sección 8 muestra cómo se corresponden. SEMSEproject tiene exactamente dos recorridos de cotización: el del cliente (sin cambios) y este. El prototipo HTML y la ruta de laboratorio no forman parte de esta entrega: siguen en la rama `feat/restoration-estimator-local`.

## 1. Problema y resultado

Un contratista recibe un alcance en PDF y necesita preparar su oferta: qué partidas entran, cuántas horas y días, con qué cuadrilla, cuánto cuesta y qué falta confirmar. Hoy lo hace en una hoja aparte. Resultado: desde la app sube el PDF (o pega las partidas), revisa lo leído, indica su cuadrilla y costos, y obtiene un borrador con rango de días y precio, su plan elegido comparado con la estimación de SEMSE, y una lista corta de pendientes con cómo resolverlos. Nada se publica, envía ni aprueba.

## 2. Alcance

Incluido:

1. Importar el alcance desde PDF (lectura en el servidor con OCR local) o CSV, conservando número de partida, página, descripción, cantidad, unidad, grupo y **zona solo si el documento la nombra**. Sin zonas se trabaja con el total de la obra; nunca se inventan habitaciones. Cada partida queda revisable y editable; las dudas de lectura se marcan.
2. Estados por partida: incluida, excluida, pendiente. Ni las excluidas ni las pendientes suman; las pendientes se ven y no se convierten en cero. Excluir no es eliminar: una partida importada del documento no se borra, y si se edita se conserva lo leído. Sin rendimiento publicado, la actividad queda fuera del cálculo y aparece como pregunta. Las horas indicadas por el profesional son estimación referencial, nunca medición.
3. Costos internos: tarifa por persona, comida por persona y día, transporte por día.
4. Tres valores independientes: **jornadas del plan elegido** por el profesional, **estimación de SEMSE** (escenarios) y **tope de jornadas cobrables**. Cambiar el plan no altera la estimación y viceversa.
5. Simulación opcional de precio fijo por escenario (margen y riesgo del contratista). No altera la oferta ni el cobro diario.
6. Escenarios optimista, probable y conservador con días, horas-persona y costo.
7. Comparación de cuadrillas: mismo alcance con una persona menos, la actual y una o dos más, y por método: **por habitación**, **por función** y **mixto**. Las horas de trabajo son idénticas en todas las opciones. Por habitación solo se ofrece si el documento nombra al menos dos zonas.
8. Plan diario por trabajador, zona, horas y secuencia (escenario probable), solo como consulta. El seguimiento operativo es de las aplicaciones del trabajador y del supervisor.
9. **Trabajo ya ejecutado** por partida: hecha, falta lijado y textura (drywall instalado) o falta una mano. Lo ejecutado se ve, no suma horas y no se vuelve a cobrar.
10. **Trabajo fuera del plazo elegido**: horas y actividades que no caben en las jornadas del plan. Nunca se comprimen las horas para que quepan.
11. **Bloqueos**: una actividad no se programa mientras falte el secado, la confirmación o las horas de una anterior.
12. Mensajes cortos por pendiente: qué revisar y cómo resolverlo.
13. Guardar como borrador de BuildOps (estado `estimating`) solo con acción explícita y con escrituras habilitadas.

Fuera de alcance: checklist del supervisor, Time Tracker, memoria operativa y aprendizaje de rendimientos (integraciones posteriores, no se duplican aquí); envío de ofertas, cobros, contratos, obras activas o asignaciones; landing y Site (los mantiene otro agente según el contrato de la sección 6).

### 2.1 Secuencia por zona

| Orden | Actividad | Espera antes de la siguiente |
| --- | --- | --- |
| 1 | Protección e inspección | ninguna |
| 2 | Aislamiento, cuando corresponda | ninguna |
| 3 | Drywall, juntas y acabado, cuando falten | secado del compuesto |
| 4 | Lijado y textura | secado de la textura |
| 5 | Imprimación | repintado según ficha técnica |
| 6 | Pintura de paredes (con espera entre manos) | **secado confirmado** |
| 7 | Instalación del zócalo | ninguna |
| 8 | Preparación, sellado y pintura del zócalo | secado de la pintura |
| 9 | Puertas, gabinetes y electrodomésticos | ninguna |
| 10 | Retoques y limpieza final | fin |

- Si una actividad no está en el alcance, la siguiente depende de la última anterior que sí esté, con la espera de esa.
- Las zonas son independientes y pueden trabajarse en paralelo. Una partida sin zona vale para toda la obra: espera a todas las zonas y todas la esperan.
- Una espera solo sale de la ficha técnica del rendimiento o de la respuesta del profesional (0 = ya está seco). Sin dato, el plan diario se detiene ahí y muestra qué falta. Días y costo se calculan como **mínimo** y se rotulan así.

### 2.2 Qué significa cada cifra

| Cifra | Qué es | Quién la ve |
| --- | --- | --- |
| Costo | lo que gasta el contratista | solo el profesional |
| Cobro | tarifa por jornada, hasta el tope propuesto | profesional y borrador |
| Margen | cobro menos costo | solo el profesional |
| Precio fijo simulado | prueba de otro tipo de cobro; no cambia nada | solo el profesional |
| Aprobación | acto de una persona, fuera de esta pantalla. Aquí siempre «sin aprobar» | — |

Mientras falten horas, secados o decisiones el resultado es **parcial**: se rotula como subtotal y nunca como precio para el cliente. El tope es una **propuesta** de cobro, no una aprobación.

## 3. Roles, datos y límites

| Rol | Acceso |
| --- | --- |
| Visitante | `/cotizador/profesional` lo lleva a iniciar sesión y vuelve con su idioma. |
| Cliente | 403 informativo con enlace a su propio cotizador. Nunca ve costos, tarifas ni márgenes. |
| Profesional (rol PRO) | Calcula borradores en su tenant. Guarda solo si las escrituras están habilitadas. |

- El servidor decide rol y tenant con la identidad real de la sesión. No hay cuentas, puertos ni marcos de laboratorio en esta ruta.
- Costos internos (tarifas, comida, transporte, costo diario, margen) se muestran solo al profesional y **no se guardan** en el plan de BuildOps. De cada partida se guardan únicamente los campos conocidos.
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
11. Secuencia: en cada zona, ninguna hora de zócalo ocurre antes de terminar la pintura de paredes y su secado; vale también si faltan actividades intermedias. Dos zonas avanzan en paralelo.
12. Sin secado confirmado u horas de una actividad anterior, las siguientes aparecen como bloqueadas con su motivo, y no en el plan diario.
13. Drywall hecho con «falta lijado y textura» no suma horas de drywall y pide solo las de lijado y textura. Con «falta una mano», la pintura vale la mitad de las horas de dos manos.
14. Una partida pendiente con cantidad no cambia días, costo ni cobro.
15. Los tres métodos de cuadrilla suman las mismas horas de trabajo. Sin zonas, «por habitación» no se ofrece y dice por qué.
16. Horas del plan + fuera de plazo + bloqueadas = horas estimadas de las actividades con horas.
17. Resultado parcial: la tarjeta principal dice que no es el precio para el cliente, en ES y EN, y el borrador guardado queda marcado como parcial.
18. En 375 px el botón de calcular recibe el toque: ni la barra inferior ni el asistente lo tapan.
19. La pantalla no produce errores de hidratación para un profesional.
20. Con base de datos real aislada: un PRO guarda y lee su plan; otra organización, otro tenant, un cliente y un trabajador no lo leen ni le adjuntan documentos; el PDF llega a Evidencias al promover.

## 6. Contrato para landing y Site

- Enlace profesional: `/cotizador/profesional?lang=es` o `?lang=en` (ruta relativa al dominio de la app).
- Comprobar disponibilidad con `HEAD /cotizador/profesional`: 204 activo, 404 inactivo. Si 404, mostrar el texto sin botón.
- La entrada del cliente no cambia.
- Ruta definitiva: no cambiará con la activación. La landing no debe enlazar `/buildops/restoration` directamente.

## 7. Evidencia y pendientes

Se registran en `docs/reportes/` con el SHA probado. Pendiente de esta entrega: CI de la versión integrada, despliegue verificado y prueba en producción con un caso permitido.

## 8. Correspondencia con `ui.two-quote-entrypoints`

| Criterio de esa spec | Dónde se cumple aquí |
| --- | --- |
| 1. Cliente en su recorrido, ES/EN | No se toca; regresión en la prueba de navegador |
| 2. Profesional tras iniciar sesión; permitido, denegado y regreso | Criterio 6 |
| 3. Cantidades y estados conservados; excluidas no suman; manual = estimación | Criterios 5, 13 y 14 |
| 4. Plan, estimación y tope separados; datos incompletos | Criterios 2, 12, 16 y 17 |
| 5. Móvil y escritorio; sin enlace que falle si está apagado | Criterios 9 y 18; `HEAD` en sección 6 |
| 6. No crea publicaciones, pagos ni tareas | Criterio 8 |

Diferencias resueltas: esa spec declara `feature_flags: []`; las variables viven aquí (sección 4). Esa spec deja BuildOps «por separado»; aquí se guarda solo un **borrador** y con una variable aparte, de modo que la entrada profesional puede publicarse en modo consulta sin él.

Dependencia: la fusión de #1330 debe ir antes o junto con esta. #1314 y #1315 **no** son dependencias: ningún archivo de esta entrega los importa.

## 9. Registro de aprobación

| Fecha | Qué | Estado |
| --- | --- | --- |
| 2026-12-22 | Alcance de la versión 1.1 e implementación local (encargo de la persona responsable del producto) | autorizado |
| — | Aprobación formal de esta spec y de #1330 | pendiente |
| — | Subir la rama, PR, fusión, despliegue y activación | pendiente, cada una por separado |
