export type PortfolioJob = {
  id: string;
  title: string;
  status: string;
  amount: number | null;
  dueAt: string | null;
  urgency: string | null;
};

export const PORTFOLIO_JOB_LIMIT = 8;
export const PORTFOLIO_CHAR_BUDGET = 1200;

const URGENCY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

function asMoney(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  if (value && typeof value === "object" && typeof (value as { toNumber?: unknown }).toNumber === "function") {
    const amount = (value as { toNumber: () => number }).toNumber();
    return typeof amount === "number" && Number.isFinite(amount) ? amount : null;
  }
  return null;
}

export function portfolioAmount(budgetMax: unknown, budgetMin: unknown): number | null {
  return asMoney(budgetMax) ?? asMoney(budgetMin);
}

export function portfolioDue(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  return null;
}

export function toPortfolioJobs(rows: Array<{
  id: string;
  title: string;
  status: string;
  budgetMin?: unknown;
  budgetMax?: unknown;
  deadline?: unknown;
  urgency?: unknown;
}>): PortfolioJob[] {
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    amount: portfolioAmount(row.budgetMax, row.budgetMin),
    dueAt: portfolioDue(row.deadline),
    urgency: typeof row.urgency === "string" ? row.urgency : null,
  }));
}

/** Vencidos primero, luego urgencia, luego la fecha más próxima. */
export function rankPortfolioJobs(jobs: PortfolioJob[], now = Date.now()): PortfolioJob[] {
  return [...jobs].sort((left, right) => {
    const leftLate = left.dueAt !== null && Date.parse(left.dueAt) < now ? 0 : 1;
    const rightLate = right.dueAt !== null && Date.parse(right.dueAt) < now ? 0 : 1;
    if (leftLate !== rightLate) return leftLate - rightLate;
    const leftUrgency = URGENCY_RANK[left.urgency ?? ""] ?? 4;
    const rightUrgency = URGENCY_RANK[right.urgency ?? ""] ?? 4;
    if (leftUrgency !== rightUrgency) return leftUrgency - rightUrgency;
    const leftDue = left.dueAt ? Date.parse(left.dueAt) : Number.POSITIVE_INFINITY;
    const rightDue = right.dueAt ? Date.parse(right.dueAt) : Number.POSITIVE_INFINITY;
    if (leftDue !== rightDue) return leftDue - rightDue;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

export function formatPortfolioBlock(jobs: PortfolioJob[], now = Date.now()): string {
  const lines = ["## Cartera (sin proyecto activo, por urgencia)"];
  for (const job of rankPortfolioJobs(jobs, now).slice(0, PORTFOLIO_JOB_LIMIT)) {
    const amount = job.amount === null ? "s/monto" : `$${Math.round(job.amount).toLocaleString("en-US")}`;
    const due = job.dueAt ? job.dueAt.slice(0, 10) : "sin fecha";
    const title = job.title.replace(/\s+/g, " ").slice(0, 80);
    const line = `- ${job.id} | ${title} | ${job.status} | ${amount} | vence ${due}`;
    if (`${lines.join("\n")}\n${line}`.length > PORTFOLIO_CHAR_BUDGET) break;
    lines.push(line);
  }
  return lines.length === 1 ? "" : lines.join("\n");
}
