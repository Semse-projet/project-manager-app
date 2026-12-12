export type GroundingMark = "verified" | "general";

/** Marca si la respuesta cita un dato de la cuenta o solo conocimiento general. */
export function groundingMarks(response: string, facts: string[]): GroundingMark[] {
  const haystack = response.toLocaleLowerCase("es");
  const cited = facts.some((fact) => {
    const needle = fact.trim().toLocaleLowerCase("es");
    return needle.length >= 4 && haystack.includes(needle);
  });
  if (!cited) return ["general"];
  if (response.trim().length > 180) return ["verified", "general"];
  return ["verified"];
}
