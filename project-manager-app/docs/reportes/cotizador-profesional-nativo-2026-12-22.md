# Cotizador profesional nativo — reporte del 22-dic-2026

Spec: `docs/specs/ui/professional-quote-native.spec.md` (DRAFT). Rama local `feat/restoration-estimator-local`, sin push. Datos ficticios en todas las pruebas.

## Resumen no técnico

- Queda **un solo cotizador profesional**, dentro de la app (BuildOps). El del cliente no se tocó.
- El enlace para la landing y el Site es **`/cotizador/profesional?lang=es`** (o `lang=en`). Si alguien no ha iniciado sesión, lo lleva al acceso y lo devuelve en su idioma; un cliente ve un aviso y un enlace a su propio cotizador; un profesional entra a la pantalla.
- La pantalla muestra por separado **tu plan**, **la estimación de SEMSE** y **el tope cobrable**. Con costo diario de $710 y cobro de $910 con tope de 4: 4 días dejan $800, 5 días dejan $90, 6 días pierden $620. La estimación de SEMSE no cambia al mover el plan.
- Nuevo: simulación de **precio fijo** (no cambia la oferta), **comparación de cuadrillas**, **plan diario por trabajador** (solo consulta) y una lista corta de **qué revisar y cómo resolverlo**.
- **Está apagado por defecto.** Se puede encender solo para consultar (calcular, sin subir ni guardar nada) y, por separado, activar la subida de PDF y el guardado del borrador.
- Nada se envía, publica ni aprueba. Guardar crea un borrador en BuildOps sin costos internos.
- **Falta antes de publicar:** prueba en navegador con la app completa, compilación y CI, y despliegue verificado. La prueba de navegador está bloqueada porque esta copia del proyecto usa librerías de otra copia más antigua; hace falta instalar las suyas (descarga que requiere tu autorización).

## Reporte técnico

### Auditoría

| Pieza | Antes | Ahora |
| --- | --- | --- |
| `runRestorationEstimate` | escenarios, tope, what-if, plan por trabajador | + `workPlan`, `fixedPrice`, `crewComparison` |
| `calculateProfessionalQuoteDraft` (laboratorio) | fórmula propia del plan | usa `restorationPlanOutcome` (fórmula única) |
| `/cotizador/profesional` | iframe a localhost:4817 y usuario ficticio `usr_worker_001` | redirección por sesión real a `/buildops/restoration` |
| Gate API/web | solo `NODE_ENV` dev/test + flag local | `SEMSE_PRO_QUOTE_ENABLED` (consulta) y `SEMSE_PRO_QUOTE_WRITES` (escrituras); atajo local intacto |
| Escrituras (plans, scan, source-documents) | mismo gate que el cálculo | gate propio de escrituras |

Main avanzó 8 commits (Prometeo) desde la base de la rama, sin tocar estos archivos. PR #1330 (doc) sigue en borrador. PR abiertos relacionados por tema: #1314/#1315 (intake multioficio): no tocan estos archivos.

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
| API restauración y documentos | 39/41 | 42/44 |
| web | 12/12 | 19/19 |

- Los 2 fallos de API son los mismos antes y después: `restoration-plan.controller.test.ts` y `buildops-source-documents.controller.test.ts` importan `apps/api/dist`, que no se puede compilar sin dependencias propias.
- Hallazgo: `packages/tools/dist` estaba desactualizado (compilado 5:27, código 14:07); se recompiló antes de la línea base definitiva.
- Mutaciones: 7/7 roturas deliberadas detectadas (tope ignorado, cuadrilla menor omitida, escrituras sin flag, simulación guardada en el plan, precio fijo enviado al guardar, cliente admitido, escrituras web sin flag).
- Typecheck: web (archivos tocados) 0 errores, exit 0. API: 0 errores en restauración, BuildOps y tools; 113 errores preexistentes en archivos ajenos por el cliente Prisma de la otra copia (igual que antes).
- ESLint de los archivos web tocados: sin hallazgos. `pnpm spec:validate:strict`: 254 specs, 0 errores.

### Bloqueos y pendientes

1. `node_modules` del worktree es un enlace a otra copia con paquetes viejos (zod 3, Prisma antiguo, `@semse/*` sin `dist`). Next no arranca en este worktree (`@semse/auth/rbac` no resuelve), por eso no hay prueba de navegador, build ni typecheck completo. Solución: `pnpm install` + `prisma generate` propios del worktree (descarga; requiere autorización).
2. El arnés de laboratorio `packages/tools/test/professional-quote-browser.local.mjs` esperaba el iframe de `/cotizador/profesional`; esa ruta ya no lo sirve. La demo HTML sigue funcionando sola en su puerto como referencia.
3. Sin CI, sin despliegue. Para producción: CI de la versión integrada, Tesseract en la imagen (commit separable), y activar las variables en Railway con aprobación.
4. Contrato para ChatGPT (landing/Site): enlace `/cotizador/profesional?lang=es|en`; `HEAD` 204 activo / 404 inactivo.
