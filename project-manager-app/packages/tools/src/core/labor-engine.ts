import type { LaborEstimate } from "./types.js";

/**
 * Labor contract.
 *
 * Canonical unit: PERSON-HOURS (`personHours`) = total labor effort, independent of crew size.
 *   elapsedHours = personHours / (crewSize × productivityFactor)
 *   laborCost    = (personHours / productivityFactor) × hourlyRate
 * With the default productivityFactor of 1 (proportional productivity) these reduce to
 *   elapsedHours = personHours / crewSize  and  laborCost = personHours × hourlyRate.
 *
 * Migration (see docs/labor-person-hours-migration.md): historically `baseHours` was priced as
 * `hours × crewSize × rate` but scheduled as `hours / (8 × crewSize)` days, i.e. it was treated as
 * per-crew-member hours for cost and as person-hours for time. To avoid silently repricing every
 * trade, the legacy behaviour stays the DEFAULT (`hoursBasis` omitted → "per_crew_member") and a
 * trade opts in with `hoursBasis: "person_hours"` once its hour formula has been verified to
 * produce total effort. Legacy fields (`hours`, `days`, `totalCost`) are unchanged for legacy callers.
 */
export type HoursBasis = "per_crew_member" | "person_hours";

export type LaborProfile = {
  baseHours: number;
  crewSize: number;
  ratePerHour: number;
  difficulty: LaborEstimate["difficulty"];
  notes?: string[];
  /** Unit of `baseHours`. Omitted = legacy "per_crew_member" (cost = hours × crew × rate). */
  hoursBasis?: HoursBasis;
  /**
   * Crew productivity relative to proportional scaling, in (0, 1]. 1 = doubling the crew halves the
   * elapsed time. Below 1 models diminishing returns: more elapsed time and more paid person-hours.
   * Only used with `hoursBasis: "person_hours"`.
   */
  productivityFactor?: number;
};

export function estimateLabor(profile: LaborProfile): LaborEstimate {
  const base = Math.max(0, Number.isFinite(profile.baseHours) ? profile.baseHours : 0);
  const crew = Math.max(1, Math.round(profile.crewSize));

  if (profile.hoursBasis === "person_hours") {
    const pf = clampProductivity(profile.productivityFactor);
    const personHours = base;
    const paidPersonHours = personHours / pf;
    const elapsedHours = personHours / (crew * pf);
    const laborCost = round2(paidPersonHours * profile.ratePerHour);
    return {
      hours: round2(personHours),
      crewSize: crew,
      days: Math.max(1, Math.ceil(elapsedHours / 8)),
      ratePerHour: round2(profile.ratePerHour),
      totalCost: laborCost,
      difficulty: profile.difficulty,
      notes: profile.notes ?? [],
      hoursBasis: "person_hours",
      personHours: round2(personHours),
      elapsedHours: round2(elapsedHours),
      laborCost,
      productivityFactor: pf,
    };
  }

  // Legacy behaviour, byte-for-byte for hours/crewSize/days/ratePerHour/totalCost.
  const totalCost = round2(base * crew * profile.ratePerHour);
  return {
    hours: round2(base),
    crewSize: crew,
    days: Math.max(1, Math.ceil(base / (8 * crew))),
    ratePerHour: round2(profile.ratePerHour),
    totalCost,
    difficulty: profile.difficulty,
    notes: profile.notes ?? [],
    hoursBasis: "per_crew_member",
    // What the legacy cost actually pays for: every crew member works `base` hours.
    personHours: round2(base * crew),
    elapsedHours: round2(base),
    laborCost: totalCost,
    productivityFactor: 1,
  };
}

function clampProductivity(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 1;
  return Math.min(1, Math.max(0.1, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
