# Correcciones del recorrido Cliente (5 dic 2026)

Base de desarrollo: `8a9c2697cd2075e5b9089eadfc5e9467ab86f22e`.
Contrato existente: `docs/specs/ui/client-flows-remediation.spec.md` (APPROVED). No se añade capacidad, estado, permiso ni ruta de escritura.

| Hallazgo | Corrección propuesta |
|---|---|
| C-01 | El historial reconcilia disputas con la relación proyecto–trabajo visible para el actor y muestra indisponibilidad en lugar de un vacío si la consulta falla. |
| C-02 | Totales desconocidos o parciales se presentan con un guion y aviso; 429 detiene el lote en vez de simular una transacción inexistente. La disponibilidad de fondeo no se afirma si faltó la consulta. |
| C-03 | Solo Cliente ve la decisión de gobernanza del servidor sin un segundo dictamen visual local. No se cambian las acciones de liberación, sus precondiciones ni su ejecución. |
| C-04 | La cronología distingue falta de plan, error y ausencia de eventos; enlaza el detalle para hitos y evidencias. |
| C-05 | El presupuesto en revisión se identifica como monto que se confirma al publicar; precio base y plazo se presentan como orientativos. No cambia la fórmula. |
| C-06 | Etiquetas de hitos, escrow y estados de evidencia más legibles, acceso a propuestas e indicadores nuevos traducidos donde se añadieron al catálogo. No es una certificación de cobertura ES/EN completa. |
| C-07 | La sección de comprador ofrece Propuestas recibidas; Mis propuestas sigue en el área de contratista. |
| C-08 | La evidencia muestra contexto del hito si el servidor lo devuelve y no declara ausencia o suficiencia con datos incompletos. |
| C-09 | Mensajes de Cuadrillas y Reportes distinguen habilitación, carga, error y lista vacía. No se activó ninguna función. |

Verificación local: 28 pruebas focalizadas, `spec-validate.mjs --strict` y `git diff --check`. Falta verificar CI de la revisión integrada, un smoke con una única obra sintética y las transiciones de pago en sandbox; no se autoriza ni se ejecuta fusión, despliegue, cobro ni cambio de flags en esta entrega. Revertir el commit completo si las pruebas del preview detectan regresión; no hay migraciones ni datos que revertir.
