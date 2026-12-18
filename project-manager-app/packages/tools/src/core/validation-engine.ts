import type { ValidationIssue, ValidationSeverity } from "./types.js";

export function required(field: string, value: unknown): ValidationIssue | null {
  if (value === null || value === undefined || value === "") {
    return { field, severity: "error", message: `${field} es requerido.` };
  }
  return null;
}

export function positive(field: string, value: number, label = field): ValidationIssue | null {
  if (!Number.isFinite(value)) {
    return { field, severity: "error", message: `${label} debe ser un número válido.` };
  }
  if (value <= 0) {
    return { field, severity: "error", message: `${label} debe ser mayor a 0.` };
  }
  return null;
}

export function range(
  field: string, value: number, min: number, max: number, label = field
): ValidationIssue | null {
  if (!Number.isFinite(value)) {
    return {
      field,
      severity: "error",
      message: `${label} debe ser un número válido.`,
      suggestion: `Valor actual: ${String(value)}`,
    };
  }
  if (value < min || value > max) {
    return {
      field,
      severity: "error",
      message: `${label} debe estar entre ${min} y ${max}.`,
      suggestion: `Valor actual: ${value}`,
    };
  }
  return null;
}

export function oneOf<T extends string>(
  field: string,
  value: unknown,
  allowed: readonly T[],
  label = field,
): ValidationIssue | null {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    return {
      field,
      severity: "error",
      message: `${label} debe ser uno de: ${allowed.join(", ")}.`,
      suggestion: `Valor actual: ${String(value)}`,
    };
  }
  return null;
}

export function warn(field: string, message: string, suggestion?: string): ValidationIssue {
  return { field, severity: "warning" as ValidationSeverity, message, suggestion };
}

export function info(field: string, message: string): ValidationIssue {
  return { field, severity: "info" as ValidationSeverity, message };
}

export function collect(...results: (ValidationIssue | null)[]): ValidationIssue[] {
  return results.filter((r): r is ValidationIssue => r !== null);
}

const COST_SUMMARY_COMPONENTS = ["materials", "labor", "overhead", "profit", "semseFee", "taxes", "total"] as const;

/**
 * Output-side invariant: every component of a cost summary must be a finite, non-negative number.
 * Input validation alone cannot catch an engine that derives a component by subtraction (a "plug"
 * figure) and goes negative; without this check such a result is reported as valid.
 */
export function costSummaryIssues(costs: Partial<Record<(typeof COST_SUMMARY_COMPONENTS)[number], number>>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const key of COST_SUMMARY_COMPONENTS) {
    const value = costs[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      issues.push({
        field: `costs.${key}`,
        severity: "error" as ValidationSeverity,
        message: `El componente de costo "${key}" no es un monto finito y no negativo (${String(value)}).`,
      });
    }
  }
  return issues;
}

export function isValid(issues: ValidationIssue[]): boolean {
  return !issues.some((i) => i.severity === "error");
}
