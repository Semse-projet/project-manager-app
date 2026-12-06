# Reporte G6 P3 — Corrección de términos y privacidad públicos

Fecha: 2026-12-06. Aprobación del propietario: opción «Solo arreglar términos (P3)», 13:05 UTC.
Propuesta en Drive: G6 (1DrRYG53WBXKXCDRLzsLfK4a7V_2CuR7ddPJq_ODfYuA).

## Motivo

`/terms` en producción (main a01becfe) prometía un «sistema de escrow para protección de
pagos», depósito en escrow por hito, comisión por transacción y aprobación automática de
hitos, y nombraba como contraparte a «SEMSE Project LLC». Pagos/escrow están fuera del
piloto (G0, D4) y los documentos jurídicos (M11, índice jurídico v1.1) prohíben prometerlos.
El nombre legal según Sunbiz es SEMSEPROJET L.L.C. (L25000413368); el cambio de nombre
está en borrador sin firmar. `/privacy` no cubría horas, tareas, partes diarios ni la
ubicación del trabajador usada por la geocerca (G0: ubicación = dato personal).

## Cambios (solo texto)

- Términos: entidad legal correcta con nombre comercial; sección 4 reescrita (SEMSE no
  procesa, custodia ni retiene pagos, no ofrece escrow, no cobra comisiones); se quitan
  depósito en escrow, aprobación automática por silencio y referencias a liberar/recibir
  pagos; tope de responsabilidad ya no se mide en comisiones; fecha 6-12-2026.
- Privacidad: datos de operación en campo, ubicación de obra, ubicación del trabajador
  opcional con aceptación expresa y revocable, acceso de la propia empresa limitado a su
  organización; se quitan las menciones a escrow y proveedores de pagos.

## Límites

- No es texto revisado por abogado: queda sujeto a la revisión de G6 P4.
- Otras páginas públicas siguen mencionando escrow (`(public)/page.tsx`,
  `(public)/modules/[id]`, `(public)/worker/apply`): fuera del alcance aprobado; pendiente.
- No hay registro de aceptación de términos para usuarios (solo `ContributorTermsVersion`).
- Validación: eslint de los 2 archivos OK. No se fusiona sin autorización aparte.
