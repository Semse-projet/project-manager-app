/**
 * Estado de hito para las pantallas que usan claves en mayúsculas
 * (`DRAFT`, `REJECTED`, ...). La API devuelve el estado en minúsculas
 * (`toMilestoneRecord`), así que hay que normalizar antes de comparar.
 */
export function normalizeMilestoneStatus(raw: unknown): string {
  return typeof raw === "string" && raw.trim() ? raw.trim().toUpperCase() : "DRAFT";
}
