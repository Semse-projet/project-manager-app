import type { LaborEstimate } from "./types.js";

/**
 * Labor contract. Canonical unit: PERSON-HOURS.
 *
 *   hourUnit "person"      baseHours = total effort.      elapsed = hours / (crew × productivity)
 *   hourUnit "crew"        baseHours = elapsed time of the whole crew. personHours = hours × crew
 *   hourUnit "legacy-crew" same math as "crew", flagged: the trade's hours were never calibrated
 *
 *   laborCost = paid person-hours × individual rate      (never multiplied by crew again)
 *   days      = ceil(elapsedHours / 8), minimum 1
 *
 * `productivityFactor` in (0, 1] (default 1 = proportional) only applies to "person": below 1 the crew
 * needs more elapsed time and more paid person-hours. See docs/labor-person-hours-migration.md.
 *
 * Integration note: this merges two independent proposals for the same contract. The `hourUnit` /
 * RangeError validation / "legacy-crew" warning come from the external review; `elapsedHours`,
 * `laborCost` and `productivityFactor` come from the earlier local work. The omitted-unit default is
 * "person", so every in-repo caller must pass its unit explicitly (all 24 do).
 */
export type HourUnit = "person" | "crew" | "legacy-crew";
const UNITS: readonly string[] = ["person", "crew", "legacy-crew"];

export type LaborProfile = {
  /** Defaults to total person-hours. "crew" means time elapsed for the entire crew. */
  hourUnit?: HourUnit;
  baseHours: number;
  crewSize: number;
  ratePerHour: number;
  difficulty: LaborEstimate["difficulty"];
  notes?: string[];
  productivityFactor?: number;
};

export function estimateLabor(profile: LaborProfile): LaborEstimate {
  const { baseHours, ratePerHour, hourUnit = "person" } = profile;
  if (![baseHours, ratePerHour, profile.crewSize].every(Number.isFinite) || ratePerHour < 0 || !UNITS.includes(hourUnit)) {
    throw new RangeError("Invalid labor inputs or hour unit");
  }
  const crewSize = Math.max(1, Math.round(profile.crewSize));
  const hours = Math.max(0, baseHours);
  const pf = hourUnit === "person" ? clampProductivity(profile.productivityFactor) : 1;

  const personHours = hourUnit === "person" ? hours : hours * crewSize;
  const elapsedHours = hourUnit === "person" ? hours / (crewSize * pf) : hours;
  const paidPersonHours = personHours / pf;
  const totalCost = round2(paidPersonHours * ratePerHour);
  if (![round2(personHours), totalCost, round2(ratePerHour)].every(Number.isFinite)) {
    throw new RangeError("Labor estimate overflow");
  }
  return {
    hours: round2(hours),
    hourUnit,
    personHours: round2(personHours),
    elapsedHours: round2(elapsedHours),
    crewSize,
    days: Math.max(1, Math.ceil(elapsedHours / 8)),
    ratePerHour: round2(ratePerHour),
    totalCost,
    laborCost: totalCost,
    productivityFactor: pf,
    difficulty: profile.difficulty,
    notes: hourUnit === "legacy-crew"
      ? [...(profile.notes ?? []), "Horas de cuadrilla sin calibrar. Revisar antes de cotizar."]
      : profile.notes ?? [],
  };
}

function clampProductivity(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 1;
  return Math.min(1, Math.max(0.1, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
