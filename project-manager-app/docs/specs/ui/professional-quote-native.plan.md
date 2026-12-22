# Plan — Cotizador profesional nativo

Spec: `professional-quote-native.spec.md`. Base: commits 492bdccb, a7debaf7, e6a8410b, c85beae3, 78644631, bdf45709.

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

- Dependencias del worktree enlazadas a otra copia: typecheck, build y navegador completos requieren `pnpm install` propio (autorización de descarga pendiente).
- Tesseract en la imagen de API aumenta su tamaño (commit separado).
