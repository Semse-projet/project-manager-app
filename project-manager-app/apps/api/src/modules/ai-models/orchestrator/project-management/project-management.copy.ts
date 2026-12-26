export type PmLang = "es" | "en";

type WorkTypeId = "pintura" | "impermeabilizacion" | "remodelacion" | "drywall" | "pisos" | "techo" | "general";

type MilestoneText = { title: string; description: string };

export const EN_MILESTONES: Record<WorkTypeId, MilestoneText[]> = {
  pintura: [
    { title: "Mobilization and materials", description: "Paint purchase, floor protection, and delivery to the job." },
    { title: "Surface preparation", description: "Cleaning, patching, sanding, and primer where needed." },
    { title: "Application and finishes", description: "Paint coats, cut-ins, and the agreed touch-ups." },
    { title: "Retention and punch list", description: "Detail closeout and client acceptance to release retention." },
  ],
  impermeabilizacion: [
    { title: "Mobilization and materials", description: "Waterproofing system, sealants, and protection of areas outside the work." },
    { title: "Surface preparation", description: "Cleaning, crack repair, and slope ready for the system." },
    { title: "System application", description: "System coats per the data sheet, including joint and drain reinforcement." },
    { title: "Retention and punch list", description: "Water test or final review, and acceptance to release retention." },
  ],
  remodelacion: [
    { title: "Mobilization and materials", description: "Site protection, long-lead material order, and start." },
    { title: "Demolition and preparation", description: "Agreed removals, debris hauled off, and surface ready for the new work." },
    { title: "Rough installations", description: "Electrical, plumbing, or other routes that stay hidden before close-in." },
    { title: "Finishes", description: "Floors, paint, cabinets, or other visible finishes in the scope." },
    { title: "Retention and punch list", description: "Punch list closed and client acceptance to release retention." },
  ],
  drywall: [
    { title: "Materials and mobilization", description: "Panels, tracks, screws, and compound on site." },
    { title: "Panel installation", description: "Framing and panels installed, ready for finish." },
    { title: "Joint finish", description: "Tape, compound, sanding, and a surface ready to paint." },
    { title: "Retention and punch list", description: "Visible touch-ups closed and acceptance to release retention." },
  ],
  pisos: [
    { title: "Materials and mobilization", description: "Flooring, transitions, and adhesive or underlayment on site." },
    { title: "Substrate preparation", description: "Substrate clean, level, and dry for the chosen floor." },
    { title: "Floor installation", description: "Installation, cuts, transitions, and a rough clean." },
    { title: "Retention and punch list", description: "Loose pieces or bad cuts corrected, and client acceptance." },
  ],
  techo: [
    { title: "Materials and protection", description: "Roofing material and protection of yard, entries, and interiors." },
    { title: "Tear-off and preparation", description: "Damaged material removed and deck ready for the new roof." },
    { title: "Roof installation", description: "Covering, flashing, and seals in the agreed scope." },
    { title: "Retention and punch list", description: "Leak or open-detail review, and acceptance to release retention." },
  ],
  general: [
    { title: "Mobilization and materials", description: "Materials on site, site protection, and start." },
    { title: "Main execution", description: "The body of the agreed work, in the order the trade requires." },
    { title: "Finishes and cleanup", description: "Visible trim and a clean area ready to hand over." },
    { title: "Retention and punch list", description: "Final details closed and client acceptance to release retention." },
  ],
};

const WORK_LABEL_EN: Record<string, string> = {
  pintura: "painting",
  impermeabilización: "waterproofing",
  remodelación: "remodel",
  drywall: "drywall",
  pisos: "flooring",
  techo: "roof",
  plomería: "plumbing",
  eléctrico: "electrical",
  cerca: "fence",
  deck: "deck",
};

export function displayWorkLabel(label: string, lang: PmLang): string {
  if (lang === "es") return label;
  return WORK_LABEL_EN[label] ?? label;
}

export function pmCopy(lang: PmLang) {
  const es = lang === "es";
  return {
    lang,
    badge: {
      completo: es ? "✅ Completo" : "✅ Complete",
      progreso: es ? "🔄 En progreso" : "🔄 In progress",
      pendiente: es ? "⏳ Pendiente" : "⏳ Pending",
      alerta: es ? "🚩 Alerta" : "🚩 Alert",
    },
    schedule: es ? "Cronograma de hitos" : "Milestone schedule",
    risks: es ? "Riesgos principales" : "Top risks",
    confirmation: es ? "Mensaje de confirmación para el cliente" : "Client confirmation message",
    deadline: es ? "Plazo" : "Deadline",
    marks: es ? "Hitos intermedios" : "Intermediate milestones",
    contract: es ? "Hito para contrato" : "Contract milestone",
    priority: es ? "Prioridad de trabajos" : "Job priority",
    bottleneck: es ? "Cuellos de botella" : "Bottlenecks",
    client: es ? "Mensaje para el cliente" : "Message for the client",
    headers: es
      ? ["#", "Hito", "Descripción", "Fecha inicio", "Fecha fin", "% del total", "Monto USD", "Estado"]
      : ["#", "Milestone", "Description", "Start", "End", "% of total", "Amount USD", "Status"],
    markHeaders: es ? ["% de avance", "Fecha"] : ["% complete", "Date"],
    copyReady: (channel: "whatsapp" | "email") => es
      ? (channel === "email" ? "Email, listo para copiar" : "WhatsApp, listo para copiar")
      : (channel === "email" ? "Email, ready to copy" : "WhatsApp, ready to copy"),
    copyNote: es
      ? "Esto es un texto para copiar. No mueve pagos ni libera escrow."
      : "This is text to copy. It does not move payments or release escrow.",
    next: (action: string) => es ? `Siguiente paso recomendado: ${action}` : `Recommended next step: ${action}`,
    alertJob: (title: string, status: string) => es
      ? `${title} está ${status}.`
      : `${title} is ${status}.`,
  };
}
