import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  PORTFOLIO_CHAR_BUDGET,
  formatPortfolioBlock,
  rankPortfolioJobs,
  toPortfolioJobs,
  type PortfolioJob,
} from "../../apps/api/src/modules/ai-models/context/portfolio-summary.ts";

const NOW = Date.parse("2026-12-11T00:00:00.000Z");

function job(partial: Partial<PortfolioJob> & Pick<PortfolioJob, "id">): PortfolioJob {
  return {
    title: partial.title ?? partial.id,
    status: partial.status ?? "PUBLISHED",
    amount: partial.amount ?? null,
    dueAt: partial.dueAt ?? null,
    urgency: partial.urgency ?? null,
    ...partial,
  };
}

test("sin proyecto activo la cartera ordena por urgencia y cabe en el presupuesto", () => {
  const ranked = rankPortfolioJobs([
    job({ id: "calm", urgency: "low", dueAt: "2026-12-20T00:00:00.000Z" }),
    job({ id: "late", urgency: "medium", dueAt: "2026-12-01T00:00:00.000Z", amount: 8500, status: "IN_PROGRESS" }),
    job({ id: "hot", urgency: "urgent", dueAt: "2026-12-18T00:00:00.000Z", amount: 1200 }),
  ], NOW);
  assert.deepEqual(ranked.map((item) => item.id), ["late", "hot", "calm"]);
  const block = formatPortfolioBlock(ranked, NOW);
  assert.match(block, /sin proyecto activo/);
  assert.match(block, /late \| late \| IN_PROGRESS \| \$8,500 \| vence 2026-12-01/);
  assert.ok(block.length <= PORTFOLIO_CHAR_BUDGET);
  assert.equal(block.indexOf("late") < block.indexOf("hot"), true);
});

test("el monto sale del presupuesto y un título largo no rompe el tope", () => {
  const [row] = toPortfolioJobs([{
    id: "job_1",
    title: "x".repeat(200),
    status: "PUBLISHED",
    budgetMin: "400",
    budgetMax: { toNumber: () => 1500.4 },
    deadline: "2026-12-30",
    urgency: "high",
  }]);
  assert.equal(row!.amount, 1500.4);
  assert.equal(row!.dueAt, "2026-12-30T00:00:00.000Z");
  const many = Array.from({ length: 20 }, (_, index) => job({
    id: `job_${String(index).padStart(2, "0")}`,
    title: "Trabajo ".repeat(30),
    amount: 1000 + index,
    urgency: "high",
  }));
  const block = formatPortfolioBlock(many, NOW);
  assert.ok(block.length <= PORTFOLIO_CHAR_BUDGET);
  assert.equal(block.split("\n").length <= 9, true);
});

test("el resumen de cartera solo entra al contexto cuando no hay proyecto activo", () => {
  const source = readFileSync(
    new URL("../../apps/api/src/modules/ai-models/context/operational-context.service.ts", import.meta.url),
    "utf8",
  );
  assert.match(source, /!ctx\.activeProject && ctx\.jobs\.portfolio/);
  assert.match(source, /formatPortfolioBlock\(ctx\.jobs\.portfolio\)/);
  assert.match(source, /recent: jobs\.slice\(0, 5\)\.map/);
});
