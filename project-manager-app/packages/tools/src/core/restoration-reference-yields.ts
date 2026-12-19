import type { YieldSpec } from "./restoration-modes.js";

/**
 * REFERENTIAL yields for common restoration activities (units per person-hour), compiled 2026-12-19 from
 * publicly available material. They are NOT measurements and NOT verified: most are cost-guide / vendor figures
 * without a stated method, they disagree with each other by ~2x, and they must be replaced by the crew's own
 * calibrated measurements before any definitive quote. `level` is always "referential".
 *
 * Gaps (no usable source found, deliberately left out rather than invented): drywall strip repair per linear
 * foot, and masking/plastic protection per square foot. Those activities stay "horas no estimadas".
 */
export const REFERENCE_VERSION = "ref-2026-12-19";

const COMMON = { level: "referential" as const, version: REFERENCE_VERSION };

export const REFERENCE_YIELDS_V1: YieldSpec[] = [
  {
    ...COMMON, activity: "baseboard_install", slowest: 15, typical: 20, fastest: 40, confidence: "baja",
    source: "Guías de costo de consumo (HomeGuide, RealProjectCost, EstimationPro, HomeProjectEstimator), consultadas 2026-12-19: ~20 LF/h planificación; 40–60 LF/h solo en tramos rectos; 15–25 LF/h con esquinas y paredes cortas.",
    conditions: "Zócalo de ~3 1/4\" ya cortado a medida en habitación residencial; incluye esquinas; sin calafateo ni pintura. 40 LF/h es el extremo optimista (tramos rectos).",
    dependencies: "Requiere drywall reparado y fresado; precede al enmascarado y a la pintura.",
  },
  {
    ...COMMON, activity: "trim_finish", slowest: 15, typical: 27.5, fastest: 40, confidence: "muy_baja",
    source: "Pintura de molduras a brocha 30–80 LF/h (paintpricing.com y otras guías comerciales, 2026-12-19). Se interpretó como por mano; la operación pide sellar (1 mano) y pintar (1 mano) = dos pasadas.",
    conditions: "Brocha, molduras ya enmascaradas. Las fuentes no aclaran si el rendimiento es por mano: se asumió que sí (supuesto del analista).",
    dependencies: "Después del enmascarado; sellador seca antes de la mano de acabado.",
    derivation: "Rendimiento por pasada 30/55/80 LF/h dividido entre 2 pasadas.",
    waitMinutes: { note: "Tiempo de secado entre sellador y acabado según la ficha técnica del producto (no consultada)." },
  },
  {
    ...COMMON, activity: "trim_mask", slowest: 100, typical: 183.33, fastest: 266.67, confidence: "muy_baja",
    source: "Una guía comercial sugiere sumar 15 % al tiempo de pintura por enmascarado, preparación y limpieza (consultada 2026-12-19). No hay tasa propia para cinta sobre zócalo.",
    conditions: "Derivado: el enmascarado se modela como 15 % del tiempo de sellar y pintar zócalos. Ese 15 % se refiere a pintura general, no a cinta sobre zócalo.",
    dependencies: "Después de instalar zócalos; antes de pintar.",
    derivation: "tasa = rendimiento de trim_finish / 0.15.",
  },
  {
    ...COMMON, activity: "primer_pva", slowest: 150, typical: 200, fastest: 250, confidence: "baja",
    source: "Rodillo en paredes lisas 150–250 SF/h por mano (guías comerciales de producción de pintura, 2026-12-19). Fichas técnicas PVA: Rodda ProCoat PVA 4034A, KILZ PVA, Glidden PVA (tacto 30 min, repintado 2 h a 77 °F / 50 % HR); Valspar PVA 11288 (repintado 3–4 h).",
    conditions: "Una mano, rodillo, drywall nuevo o reparado; sin trabajo de preparación aparte.",
    dependencies: "Después de reparar y lijar el drywall; antes de pintar. Máxima espera: repintado.",
    waitMinutes: { touch: 30, recoat: 120, note: "2–4 h según producto; más con frío o humedad alta." },
  },
  {
    ...COMMON, activity: "wall_paint_2coats", slowest: 75, typical: 150, fastest: 200, confidence: "baja",
    source: "Guías comerciales (paintpricing.com, prosperitypaintingconsultants.com, mykrib.app, 2026-12-19): 150–200 SF/h para repintado interior con dos manos; 150–250 SF/h por mano; 200–300 SF/h en obra nueva con drywall limpio.",
    conditions: "Paredes lisas, brocha y rodillo, dos manos, preparación ligera. El extremo lento corresponde a 150 SF/h por mano (75 SF/h en dos manos); texturizadas son más lentas.",
    dependencies: "Después de la imprimación y de pintar zócalos si se desea cortar en limpio; secado entre manos según la ficha del producto.",
    waitMinutes: { note: "Secado entre manos según ficha técnica del producto (no consultada)." },
  },
  {
    ...COMMON, activity: "insulation_r13", slowest: 150, typical: 250, fastest: 350, confidence: "baja",
    source: "Guías de mano de obra de aislamiento (latestcost.com, smartroofingcalculator.com, greenserviceinsulation.com, 2026-12-19): 150–350 SF por hora-instalador en paredes; otra fuente 300–400 SF/h.",
    conditions: "Mantas R13 en cavidades de pared accesibles. Cantidades pequeñas (30 SF) tienen preparación proporcionalmente mayor que lo que estas tasas reflejan.",
    dependencies: "Antes de cerrar el drywall.",
  },
  {
    ...COMMON, activity: "bifold_reset", slowest: 1, typical: 1.33, fastest: 2, confidence: "muy_baja",
    source: "Quitar puerta plegable y riel: 15–30 min (blogs de entrega/instalación de electrodomésticos, 2026-12-19).",
    conditions: "Por puerta (EA), desmontar y reinstalar. Solo se encontró el tiempo de desmontaje; se asumió el mismo tiempo para reinstalar (supuesto del analista). Puertas desajustadas pueden tardar más.",
    dependencies: "Reinstalar después de pintar y secar.",
    derivation: "30–60 min por puerta = 1 a 2 puertas por hora-persona.",
  },
  {
    ...COMMON, activity: "cabinet_lower", slowest: 0.667, typical: 1, fastest: 2, confidence: "baja",
    source: "Rangos de instalación de gabinetes (estimationpro.ai, Estimate Rocket, blogs de contratistas, 2026-12-19): 0,8–1,5 h por pie lineal; valor por defecto de software 2 LF/h.",
    conditions: "Gabinetes bajos estándar, nivelado y fijación. Las fuentes no aclaran si son horas-persona o de cuadrilla; se trataron como horas-persona. Excluye demolición.",
    dependencies: "Después de pisos/pintura según secuencia; antes de encimeras.",
  },
  {
    ...COMMON, activity: "appliance_move", slowest: 0.667, typical: 1, fastest: 6, confidence: "muy_baja",
    source: "Q&A de técnicos y blogs (2026-12-19): ~1 a 1,5 h para sacar y reinstalar un refrigerador empotrado con conexiones; otra respuesta, ~10 min.",
    conditions: "Un refrigerador (EA), con desconexión y reconexión. Rango muy amplio; depende de si es empotrado y de las conexiones de agua.",
    dependencies: "Mover antes de trabajar en el área; reinstalar al final.",
  },
];
