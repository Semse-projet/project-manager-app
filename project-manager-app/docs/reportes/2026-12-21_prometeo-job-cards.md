# Tarjetas de obra en las respuestas de Prometeo

Fecha: 2026-12-21. Rama: `cursor/prometeo-job-cards-2606`. Base: `cursor/prometeo-mobile-document-attach-4f20`.

## Resumen

Cuando Prometeo responde con un presupuesto, un cronograma, evidencias pendientes o una lista de trabajos, la web y el móvil muestran tarjetas con acciones. La tabla o el texto original siguen debajo. Abrir el trabajo navega. PDF y WhatsApp no mutan. Aprobar un hito, enviar un mensaje, proponer una liberación y guardar un presupuesto piden confirmación y usan el Tool Registry.

## Checklist

- ✅ Detección en `packages/shared/src/prometeo-job-cards.ts`
- ✅ Tarjetas web y móvil, ES/EN, modo obra a 48 dp
- ✅ Sin cifras ni ids inventados; lo ausente queda `[VERIFICAR CON CLIENTE]` / `[VERIFY WITH CLIENT]`
- ✅ Tests unitarios de detección y Jest móvil de navegación y confirmación
- ❌ Merge, deploy y activación: fuera de esta sesión

## Evidencia

Los comandos y el resultado quedan en el PR. CI se registra aparte del typecheck local.

## Siguientes pasos

Revisión humana del PR borrador. No fusionar ni desplegar desde esta sesión.
