# Cotizador profesional nativo — reporte del 22-dic-2026

> Reporte de la versión 1.0 (rama `feat/restoration-estimator-local`). La versión vigente es `cotizador-profesional-nativo-v1.1-2026-12-22.md`.

Spec: `docs/specs/ui/professional-quote-native.spec.md` (DRAFT). Rama local `feat/restoration-estimator-local`, sin push. Datos ficticios en todas las pruebas.

## Resumen no técnico

- Queda **un solo cotizador profesional**, dentro de la app (BuildOps). El del cliente no se tocó.
- El enlace para la landing y el Site es **`/cotizador/profesional?lang=es`** (o `lang=en`). Si alguien no ha iniciado sesión, lo lleva al acceso y lo devuelve en su idioma; un cliente ve un aviso y un enlace a su propio cotizador; un profesional entra a la pantalla.
- La pantalla muestra por separado **tu plan**, **la estimación de SEMSE** y **el tope cobrable**. Con costo diario de $710 y cobro de $910 con tope de 4: 4 días dejan $800, 5 días dejan $90, 6 días pierden $620. La estimación de SEMSE no cambia al mover el plan.
- Nuevo: simulación de **precio fijo** (no cambia la oferta), **comparación de cuadrillas**, **plan diario por trabajador** (solo consulta) y una lista corta de **qué revisar y cómo resolverlo**.
- **Está apagado por defecto.** Se puede encender solo para consultar (calcular, sin subir ni guardar nada) y, por separado, activar la subida de PDF y el guardado del borrador.
- Nada se envía, publica ni aprueba. Guardar crea un borrador en BuildOps sin costos internos.
- **Prueba en navegador: pasa completa (16 de 16 pasos)** con la app real: entrada pública, cliente sin permiso, profesional, PDF leído por el servidor, plan elegido y tres valores, guardado sin costos internos, teclado, inglés, móvil a 375 px y tema claro/oscuro.
- Esa prueba encontró y se corrigieron **tres fallos reales**: la entrada podía redirigir a una dirección interna detrás del proxy; tras responder preguntas no se podía guardar nunca; y "Calcular" vacío no llevaba el foco al error.
- **Falta antes de publicar:** CI de la versión integrada y despliegue verificado (requieren aprobación).

## Reporte técnico

### Auditoría

| Pieza | Antes | Ahora |
| --- | --- | --- |
| `runRestorationEstimate` | escenarios, tope, what-if, plan por trabajador | + `workPlan`, `fixedPrice`, `crewComparison` |
| `calculateProfessionalQuoteDraft` (laboratorio) | fórmula propia del plan | usa `restorationPlanOutcome` (fórmula única) |
| `/cotizador/profesional` | iframe a localhost:4817 y usuario ficticio `usr_worker_001` | redirección por sesión real a `/buildops/restoration` |
| Gate API/web | solo `NODE_ENV` dev/test + flag local | `SEMSE_PRO_QUOTE_ENABLED` (consulta) y `SEMSE_PRO_QUOTE_WRITES` (escrituras); atajo local intacto |
| Escrituras (plans, scan, source-documents) | mismo gate que el cálculo | gate propio de escrituras |

Main (`30c2af00`) va 9 commits por delante de la base de la rama; ningún archivo cambió en ambos lados y la fusión de ensayo (`git merge-tree`, sin escribir nada) no da conflictos. La versión ya fusionada no se ha probado: eso le toca al CI. PR #1330 (doc) sigue en borrador. PR abiertos relacionados por tema: #1314/#1315 (intake multioficio): no tocan estos archivos.

### Commits de esta sesión

- `e6a8410b` borrador profesional con respuestas manuales (cambios de la cotización profesional)
- `c85beae3` pantalla nativa de restauración
- `78644631` lectura de PDF en el servidor (OCR local)
- `bdf45709` Tesseract en la imagen de API (separable)
- commit siguiente: integración del cotizador profesional (este reporte)

### Archivos de la integración

- tools: `restoration-service.ts` (plan elegido, precio fijo, cuadrillas, `restorationPlanOutcome`), `professional-quote-draft.ts`, golden actualizado (los campos anteriores verificados idénticos 4/4), prueba nueva `restoration-plan-outcome.test.ts`.
- API: `restoration-estimate-request.ts` (flags, campos, gate de escrituras, `plannedDays` en el plan), `restoration-estimate.controller.ts`, `buildops-source-documents.controller.ts`, pruebas en `restoration-estimate-request.test.mjs`.
- web: `lib/pro-quote-access.ts` (nuevo), `app/cotizador/profesional/route.ts`, página y proxies con modo consulta/escritura, `RestorationEstimateScreen.tsx`, `EstimateResultView.tsx`, `lib/restoration-estimate-screen.ts`, pruebas `pro-quote-access.test.mjs` y `restoration-estimate-screen.test.mjs`.
- docs: spec, plan, tareas y checklist `docs/specs/ui/professional-quote-native.*`.

### Pruebas (comandos desde `project-manager-app/`)

`node --import <ts-js-loader> --experimental-strip-types --test <archivos>`; el loader solo traduce `.js` a `.ts` cuando falta el `.js`.

| Conjunto | Línea base | Después |
| --- | --- | --- |
| tools (25→26 archivos) | 219/219 | 226/226 |
| API restauración y documentos | 39/41 | 48/48 (con `dist` compilado) |
| web | 12/12 | 20/20 |
| navegador (app completa, Next dev + API Nest real en memoria) | no ejecutable | 16/16 pasos |

- Tras `pnpm install --frozen-lockfile` y `prisma generate` propios del worktree (autorizados), `nest build` de la API compila (exit 0, incluye su typecheck) y las 2 pruebas que dependían de `apps/api/dist` pasan.
- Typecheck completo de la web (`tsc --noEmit`): 0 errores.
- Hallazgo: `packages/tools/dist` estaba desactualizado (compilado 5:27, código 14:07); se recompiló antes de la línea base definitiva.
- Mutaciones: 7/7 roturas deliberadas detectadas (tope ignorado, cuadrilla menor omitida, escrituras sin flag, simulación guardada en el plan, precio fijo enviado al guardar, cliente admitido, escrituras web sin flag).
- Typecheck: web (archivos tocados) 0 errores, exit 0. API: 0 errores en restauración, BuildOps y tools; 113 errores preexistentes en archivos ajenos por el cliente Prisma de la otra copia (igual que antes).
- ESLint de los archivos web tocados: sin hallazgos. `pnpm spec:validate:strict`: 254 specs, 0 errores.

### Prueba en navegador (`apps/web/test/restoration-screen-browser.local.mjs`)

Next dev real en el puerto 14275 + Nest en memoria con el controlador real de restauración y almacenamiento/BuildOps/Evidencias falsos; datos ficticios (PDF escaneado sintético de 8 partidas). Pasos: entrada pública (HEAD 204, login con retorno ES/EN, redirección relativa), cliente 403 y API 404, profesional a la pantalla nativa, estado vacío, foco al primer error, lectura del PDF por OCR del servidor, filtro vacío distinto del vacío inicial, fallo de red sin perder datos, resultado, plan de 10 y 12 jornadas con tope 8 (costo, cobro y margen; la estimación de SEMSE no cambia), precio fijo, cuadrillas, plan diario, guardado sin `crewRates`/comida/transporte/`dayCost`/`fixedPrice`/`workPlan`/margen, PDF adjuntado sin segunda subida, foco visible con teclado, `lang=en`, 375 px (sin desbordes, campos de 16 px, botón abajo), capturas claro/oscuro, sin errores de página de la pantalla.

Fallos reales encontrados y corregidos:

1. `/cotizador/profesional` construía la redirección absoluta con `req.url`; detrás de un proxy es el host interno (en la prueba, `localhost` en vez de `127.0.0.1`, otra sesión). Ahora usa `Location` relativo, como `app/logout`. Prueba nueva que lo vigila (mutación detectada).
2. Las respuestas salían solo de las preguntas del último resultado; el motor deja de preguntar lo respondido (comprobado: `hours:drywall_lf` desaparece tras responderla), así que la respuesta se perdía y la pantalla quedaba "Cambiaste datos" para siempre: nunca se podía guardar. Ahora se conservan las preguntas ya hechas.
3. "Calcular" sin datos buscaba el mensaje de error antes de que existiera; ahora espera un fotograma.

Ajustes del arnés (no del producto): precalentar rutas por la RAM de 6 GB, búsquedas de texto exactas, esperar la respuesta del cálculo, cerrar la página de escritorio antes de la móvil, y un reintento registrado de la lectura si el OCR de Windows (solo desarrollo, límite 60 s) se pasa de tiempo con la máquina cargada (en la corrida final no hizo falta).

Hallazgo fuera de alcance: `app/(app)/layout.tsx` (sin cambios en esta rama) falla la hidratación de React. Causa, por lectura del código: `useAppRole()` lee `document.cookie` durante el render; en el servidor no existe y devuelve `client`, y en el navegador devuelve `worker` o `admin`. Afecta a las rutas neutras como `/buildops/...`: el servidor pinta el menú de Cliente y React lo rehace. No se corrigió. La prueba lo separa con un filtro estrecho y cualquier otro error de página la hace fallar.

### Bloqueos y pendientes

1. Resuelto: el worktree tiene ahora su propio `node_modules` (antes era un enlace a otra copia, que quedó intacta). `next build` de producción de la web: pasa (exit 0, compilado en 3,5 min, tipos y lint válidos; 34 archivos con advertencias preexistentes, ninguno del cotizador; `/buildops/restoration` 22,4 kB y `/cotizador/profesional` 1,69 kB). Falta CI.
2. El arnés de laboratorio `packages/tools/test/professional-quote-browser.local.mjs` esperaba el iframe de `/cotizador/profesional`; esa ruta ya no lo sirve. La demo HTML sigue funcionando sola en su puerto como referencia.
3. Sin CI, sin despliegue. Para producción: CI de la versión integrada, Tesseract en la imagen (commit separable), y activar las variables en Railway con aprobación.
4. Contrato para ChatGPT (landing/Site): enlace `/cotizador/profesional?lang=es|en`; `HEAD` 204 activo / 404 inactivo.
