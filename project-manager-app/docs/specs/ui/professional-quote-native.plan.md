# Plan — Cotizador profesional nativo

Spec: `professional-quote-native.spec.md` v1.1. Rama `feat/pro-quote-native`, creada desde `main` (`30c2af00`) con solo los commits del cotizador. Las secciones «Auditoría» y «Diseño» describen la v1.0; la v1.1 está al final.

## Auditoría (22-dic-2026)

| Pieza | Existe | Falta / solapamiento |
| --- | --- | --- |
| Motor `runRestorationEstimate` (tools) | escenarios, tope, cobro diario, preguntas, plan por trabajador, what-if | plan elegido, precio fijo, comparación de cuadrillas |
| `calculateProfessionalQuoteDraft` (tools) | plan elegido y precio fijo | segunda fórmula del plan: se unifica en `restorationPlanOutcome` |
| API estimate/plans/scan/source-documents | gate PRO + flag local | habilitar con flag de producción; separar escrituras |
| Pantalla `/buildops/restoration` | pasos 1–5, estados, ES/EN | plan elegido, precio fijo, cuadrillas, plan diario, modo consulta |
| `/cotizador/profesional` | iframe localhost + usuario ficticio | se reemplaza por redirección a la pantalla nativa |
| Draft route y puente del prototipo | laboratorio local | se conservan solo en desarrollo como referencia |

## Diseño

1. **Un motor.** `restorationPlanOutcome({dayCost, plannedDays, dailyRate, dayLimit})` es la única fórmula del plan elegido; la usan `runRestorationEstimate` y `calculateProfessionalQuoteDraft`. `runRestorationEstimate` acepta `plannedDays` y `fixedPrice` opcionales y devuelve `workPlan`, `fixedPrice` (de `comparePricing().closed`) y `crewComparison`.
2. **Cuadrillas.** Reutiliza `prepareRestorationAnswers` + `simulateSchedule` con tamaños n−1…n+2 (1–30); las personas añadidas usan la tarifa media.
3. **Acceso.** `pro-quote-access.ts` (web) y `restorationEstimateEnabled/WritesEnabled` (API) leen las mismas variables. `/cotizador/profesional` decide: inactivo 404, anónimo login, no PRO 403, PRO 307 a la pantalla con `lang`.
4. **Escrituras.** Plans, scan y source-documents exigen escrituras; estimate solo consulta.
5. **Pantalla.** Paso 3 suma plan elegido y precio fijo; resultado suma tarjetas separadas (plan / SEMSE / tope), simulación de precio fijo, tabla de cuadrillas y plan diario plegable.

## Riesgos

- Prometeo cambia en paralelo (#1326, #1327, #1329): no se edita `agent-chat-panel.tsx`.
- Los días suben respecto de la v1.0 al respetar la secuencia. Es la corrección buscada.
- Tesseract en la imagen de API aumenta su tamaño (commit separado).

## Versión 1.1

1. **Rama separada.** Los commits del cotizador se repiten sobre `main` actual con `cherry-pick -x`. Quedan fuera #1314 y #1315, el contrato de horas-persona, el laboratorio (demo, iframe, puente público, borrador de prueba) y el panel de lectura de campo. La rama original no cambia.
2. **Secuencia** (`restoration-schedule.ts`). Un solo grafo por zona. Si falta una actividad se recorre hacia atrás hasta la última presente. Dos lecturas de la misma simulación: *mínimo* (esperas desconocidas = 0, para días y costo, rotulado) y *plan* (una espera u horas desconocidas detienen a las siguientes).
3. **Zonas.** Reparto real por partida, no porcentajes supuestos. `zone` es opcional en la partida.
4. **Trabajo ejecutado.** `work` por partida: `pending`, `done`, `finish_left`, `one_pass_left`. Se resuelve antes del cálculo: no hay rendimientos nuevos.
5. **Cuadrillas** (`restoration-crew.ts`). El simulador asigna personas concretas; el método solo decide quién puede tomar cada tarea.
6. **Pantalla.** Cifras rotuladas según 2.2, bloqueos, fuera de plazo, zona y trabajo ejecutado por partida, textos ES/EN de actividades y bloqueos, barra de calcular por encima de la navegación móvil.
7. **Armazón.** `useAppRole` lee la cookie después de hidratar (`useSyncExternalStore`).

Reversión: apagar las variables. No hay migraciones.
