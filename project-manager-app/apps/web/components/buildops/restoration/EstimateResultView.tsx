"use client";

import { Badge, Card, FeedbackBanner, Input, MetricCard, Select } from "@/components/ui";
import { answerValue, money, summarize, threeValues, type Bilingual, type EstimateResult, type Lang, type Question } from "@/lib/restoration-estimate-screen";

type Props = {
  lang: Lang;
  result: EstimateResult;
  /** Short "what to review and how" lines, from reviewHints. */
  hints?: Bilingual[];
  typedAnswers: Record<string, string>;
  onAnswer: (id: string, value: string) => void;
};

const SCENARIO_LABEL = {
  optimistic: { es: "Optimista", en: "Optimistic" },
  probable: { es: "Probable", en: "Probable" },
  conservative: { es: "Conservador", en: "Conservative" },
} as const;

/** Reads only what the API returned; nothing here is recalculated in the browser. */
export function EstimateResultView({ lang, result, hints = [], typedAnswers, onAnswer }: Props) {
  const es = lang === "es";
  const s = summarize(result);
  const noHours = result.activities.filter((a) => a.quantity > 0 && a.hours === null && a.status === "pending_yield");
  const answerable = result.questions.filter((q) => q.kind !== "validation");
  const toVerify = result.questions.filter((q) => q.kind === "validation");
  const num = (n: number) => n.toLocaleString(es ? "es-US" : "en-US", { maximumFractionDigits: 1 });
  const three = threeValues(result);
  const plan = result.workPlan ?? null;
  const days = (n: number) => `${n} ${es ? (n === 1 ? "jornada" : "jornadas") : (n === 1 ? "day" : "days")}`;

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          accent
          label={es ? "Precio para el cliente" : "Client price"}
          value={s.price ? `${money(s.price.low, lang)} – ${money(s.price.high, lang)}` : (es ? "Falta precio" : "No price yet")}
          sub={s.price
            ? (es ? "Probable a conservador" : "Probable to conservative")
            : (es ? "Escribe el precio por día y los días aprobados" : "Enter the daily price and approved days")}
        />
        <MetricCard
          label={es ? "Duración" : "Duration"}
          value={s.days ? `${s.days.low}–${s.days.high} ${es ? "días" : "days"}` : "—"}
          sub={es ? "Días de trabajo, probable a conservador" : "Workdays, probable to conservative"}
        />
        <MetricCard
          label={es ? "Cuadrilla" : "Crew"}
          value={`${result.crew} ${es ? (result.crew === 1 ? "persona" : "personas") : (result.crew === 1 ? "person" : "people")}`}
          sub={`${num(result.hoursPerDay)} ${es ? "horas por día" : "hours per day"}`}
        />
        <MetricCard
          label={es ? "Costo interno por día" : "Internal cost per day"}
          value={money(result.dayCost, lang)}
          sub={es ? "Solo para ti. No se guarda en el plan." : "For you only. Not saved in the plan."}
        />
      </div>

      {s.daysNeedingApproval > 0 ? (
        <FeedbackBanner type="warn" message={es
          ? `En el escenario conservador, ${s.daysNeedingApproval} día(s) pasan el límite aprobado. Necesitan aprobación escrita del cliente antes de trabajarlos.`
          : `In the conservative case, ${s.daysNeedingApproval} day(s) go past the approved limit. They need the client's written approval before work.`} />
      ) : null}
      {noHours.length > 0 ? (
        <FeedbackBanner type="warn" message={es
          ? `Resultado parcial: ${noHours.length} actividad(es) aún no tienen horas y no están en los días ni en el precio. Responde sus preguntas abajo y recalcula.`
          : `Partial result: ${noHours.length} activit(ies) have no hours yet and are not in the days or the price. Answer their questions below and recalculate.`} />
      ) : null}

      {hints.length > 0 ? (
        <Card as="section" className="grid gap-2">
          <h3 className="text-base font-semibold text-ink">{es ? "Qué revisar" : "What to review"}</h3>
          <ul className="grid gap-1 text-sm text-ink">{hints.map((h) => <li key={h.en} className="flex gap-2"><span aria-hidden className="text-[var(--warn)]">•</span>{h[lang]}</li>)}</ul>
        </Card>
      ) : null}

      {/* A plain section: Card does not forward aria attributes, and this region needs its name. */}
      <section aria-labelledby="three-values" className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h3 id="three-values" className="text-base font-semibold text-ink">{es ? "Plan, estimación y tope" : "Plan, estimate and cap"}</h3>
        <dl className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-[var(--border)] p-3">
            <dt className="text-xs text-muted">{es ? "Tu plan" : "Your plan"}</dt>
            <dd className="text-lg font-semibold text-ink tabular-nums">{three.chosen !== null ? days(three.chosen) : (es ? "Sin plan" : "No plan")}</dd>
            <dd className="text-xs text-muted">{es ? "Las jornadas que eliges trabajar." : "The days you choose to work."}</dd>
          </div>
          <div className="rounded-lg border border-[var(--border)] p-3">
            <dt className="text-xs text-muted">{es ? "Estimación de SEMSE" : "SEMSE's estimate"}</dt>
            <dd className="text-lg font-semibold text-ink tabular-nums">{three.estimate ? `${three.estimate.low}–${three.estimate.high}` : "—"}</dd>
            <dd className="text-xs text-muted">{es ? "Probable a conservador. No cambia con tu plan." : "Probable to conservative. Does not move with your plan."}</dd>
          </div>
          <div className="rounded-lg border border-[var(--border)] p-3">
            <dt className="text-xs text-muted">{es ? "Tope cobrable" : "Billable cap"}</dt>
            <dd className="text-lg font-semibold text-ink tabular-nums">{three.cap !== null ? days(three.cap) : (es ? "Sin tope" : "No cap")}</dd>
            <dd className="text-xs text-muted">{es ? "Más allá, cada jornada necesita aprobación escrita." : "Past it, each day needs written approval."}</dd>
          </div>
        </dl>
        {plan ? (
          <div className="grid gap-1 border-t border-[var(--border)] pt-3 text-sm">
            <p className="text-ink">{es
              ? `Trabajando ${days(plan.days)}: costo ${money(plan.directCost, lang)}${plan.charge !== null ? `, cobras ${money(plan.charge, lang)} por ${days(plan.billedDays)}` : ""}.`
              : `Working ${days(plan.days)}: cost ${money(plan.directCost, lang)}${plan.charge !== null ? `, you bill ${money(plan.charge, lang)} for ${days(plan.billedDays)}` : ""}.`}</p>
            {plan.margin !== null ? (
              <p className={plan.margin < 0 ? "font-semibold text-[var(--error)]" : "font-semibold text-[var(--ok)]"}>
                {plan.margin < 0 ? (es ? `Pérdida ${money(-plan.margin, lang)}` : `Loss ${money(-plan.margin, lang)}`) : (es ? `Margen ${money(plan.margin, lang)}` : `Margin ${money(plan.margin, lang)}`)}
                <span className="font-normal text-muted"> {es ? "antes de otros costos. Solo para ti." : "before other costs. For you only."}</span>
              </p>
            ) : <p className="text-muted">{es ? "Escribe el precio por día para ver el margen." : "Enter the daily price to see the margin."}</p>}
          </div>
        ) : null}
      </section>

      <Card as="section" className="grid gap-3">
        <h3 className="text-base font-semibold text-ink">{es ? "Escenarios" : "Scenarios"}</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <caption className="sr-only">{es ? "Días y precio por escenario" : "Days and price by scenario"}</caption>
            <thead className="text-[0.68rem] uppercase tracking-widest text-muted">
              <tr>
                <th scope="col" className="py-2 pr-3">{es ? "Escenario" : "Scenario"}</th>
                <th scope="col" className="py-2 pr-3 text-right">{es ? "Días" : "Days"}</th>
                <th scope="col" className="py-2 pr-3 text-right">{es ? "Horas-persona" : "Person-hours"}</th>
                <th scope="col" className="py-2 pr-3 text-right">{es ? "Se cobra" : "Billed"}</th>
                <th scope="col" className="py-2 text-right">{es ? "Días por aprobar" : "Days to approve"}</th>
              </tr>
            </thead>
            <tbody>
              {result.scenarios.map((sc) => (
                <tr key={sc.name} className="border-t border-[var(--border)]">
                  <th scope="row" className="py-2 pr-3 font-medium text-ink">{SCENARIO_LABEL[sc.name][lang]}</th>
                  <td className="py-2 pr-3 text-right tabular-nums">{sc.days}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{num(sc.personHours)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{typeof sc.billing?.billed === "number" ? money(sc.billing.billed, lang) : (es ? "Sin precio" : "No price")}</td>
                  <td className="py-2 text-right tabular-nums">{sc.billing?.pendingApprovalDays ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {result.fixedPrice ? (
        <Card as="section" className="grid gap-3">
          <div className="grid gap-1">
            <h3 className="text-base font-semibold text-ink">{es ? `Simulación de precio fijo: ${money(result.fixedPrice.price, lang)}` : `Fixed price simulation: ${money(result.fixedPrice.price, lang)}`}</h3>
            <p className="text-sm text-muted">{es ? "Con precio fijo el riesgo de duración es tuyo. Solo es una simulación: la oferta no cambia." : "With a fixed price you carry the duration risk. Simulation only: the offer does not change."}</p>
            {!result.fixedPrice.quotable ? <p className="text-sm text-[var(--warn)]">{es ? "No conviene ofrecer precio fijo: el alcance está incompleto o hay bloqueos." : "Do not offer a fixed price yet: the scope is incomplete or there are blockers."}</p> : null}
          </div>
          <ul className="grid gap-1 text-sm">
            {result.fixedPrice.byScenario.map((x) => (
              <li key={x.scenario} className="flex flex-wrap justify-between gap-2 border-t border-[var(--border)] pt-1">
                <span className="text-ink">{SCENARIO_LABEL[x.scenario][lang]} · {days(x.days)}</span>
                <span className={x.margin < 0 ? "tabular-nums text-[var(--error)]" : "tabular-nums text-ink"}>{es ? "Margen" : "Margin"} {money(x.margin, lang)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {result.crewComparison && result.crewComparison.length > 1 ? (
        <Card as="section" className="grid gap-3">
          <div className="grid gap-1">
            <h3 className="text-base font-semibold text-ink">{es ? "Comparar cuadrillas" : "Compare crews"}</h3>
            <p className="text-sm text-muted">{es ? "El mismo alcance con otro número de personas. Las personas añadidas usan la tarifa media." : "The same scope with a different number of people. Added people use the average rate."}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[30rem] text-left text-sm">
              <caption className="sr-only">{es ? "Días y costo por tamaño de cuadrilla" : "Days and cost by crew size"}</caption>
              <thead className="text-[0.68rem] uppercase tracking-widest text-muted">
                <tr>
                  <th scope="col" className="py-2 pr-3">{es ? "Personas" : "People"}</th>
                  <th scope="col" className="py-2 pr-3 text-right">{es ? "Días" : "Days"}</th>
                  <th scope="col" className="py-2 pr-3 text-right">{es ? "Costo por día" : "Cost per day"}</th>
                  <th scope="col" className="py-2 text-right">{es ? "Costo probable" : "Probable cost"}</th>
                </tr>
              </thead>
              <tbody>
                {result.crewComparison.map((o) => (
                  <tr key={o.crew} className="border-t border-[var(--border)]">
                    <th scope="row" className="py-2 pr-3 font-medium text-ink">{o.crew}{o.current ? (es ? " (actual)" : " (current)") : ""}</th>
                    <td className="py-2 pr-3 text-right tabular-nums">{o.days.probable !== null ? `${o.days.probable}–${o.days.conservative}` : "—"}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{money(o.dayCost, lang)}</td>
                    <td className="py-2 text-right tabular-nums">{o.cost.probable !== null ? money(o.cost.probable, lang) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {result.plan && result.plan.length > 0 ? (
        <Card as="section" className="grid gap-2">
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-base font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">{es ? `Plan diario por trabajador (${result.plan.length} ${result.plan.length === 1 ? "día" : "días"}, escenario probable)` : `Daily plan by worker (${result.plan.length} ${result.plan.length === 1 ? "day" : "days"}, probable case)`}</summary>
            <p className="mt-1 text-xs text-muted">{es ? "Solo consulta: reparto simulado de horas por zona y secuencia. No crea tareas ni asignaciones." : "View only: a simulated split of hours by zone and sequence. It creates no tasks or assignments."}</p>
            <ol className="mt-3 grid gap-3">
              {result.plan.map((d) => (
                <li key={d.day} className="grid gap-1 rounded-lg border border-[var(--border)] p-3 text-sm">
                  <p className="font-semibold text-ink">{es ? `Día ${d.day}` : `Day ${d.day}`}</p>
                  <ul className="grid gap-1">
                    {d.workers.filter((w) => w.tasks.length).map((w) => (
                      <li key={w.worker} className="text-muted"><span className="text-ink">{w.worker}</span> · {num(w.hours)} h: {w.tasks.map((t) => `${t.activity} (${t.zone}, ${num(t.hours)} h)`).join("; ")}</li>
                    ))}
                  </ul>
                  {d.unassigned && d.unassigned.length > 0 ? <p className="text-xs text-[var(--warn)]">{es ? "Horas sin asignar: " : "Unassigned hours: "}{d.unassigned.map((u) => `${u.activity} ${num(u.hours)} h`).join("; ")}</p> : null}
                </li>
              ))}
            </ol>
          </details>
        </Card>
      ) : null}

      <Card as="section" className="grid gap-3">
        <h3 className="text-base font-semibold text-ink">{es ? "Actividades" : "Activities"}</h3>
        <ul className="grid gap-2">
          {result.activities.filter((a) => a.quantity > 0).map((a) => (
            <li key={a.key} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2 text-sm">
              <span className="min-w-0 break-words text-ink">{a.label}</span>
              <span className="flex flex-wrap items-center gap-2 text-muted">
                <span className="tabular-nums">{num(a.quantity)} {a.unit}</span>
                {typeof a.hours === "number"
                  ? <span className="tabular-nums">· {num(a.hours)} {es ? "h-persona" : "person-h"}</span>
                  : <Badge variant={a.status === "pending_yield" ? "warn" : "default"}>{activityStatus(a.status, lang)}</Badge>}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">{es
          ? "Las horas salen de rendimientos publicados y de tus respuestas, no de mediciones de esta obra."
          : "Hours come from published production rates and your answers, not from measurements on this job."}</p>
      </Card>

      <Card as="section" className="grid gap-4">
        <div className="grid gap-1">
          <h3 className="text-base font-semibold text-ink">{es ? "Preguntas pendientes" : "Open questions"}</h3>
          <p className="text-sm text-muted">{answerable.length === 0
            ? (es ? "No hay preguntas abiertas." : "No open questions.")
            : (es ? "Tus respuestas entran al recalcular." : "Your answers count when you recalculate.")}</p>
        </div>
        {answerable.map((q) => <QuestionField key={q.id} lang={lang} q={q} value={typedAnswers[q.id] ?? ""} onAnswer={onAnswer} />)}
        {toVerify.length > 0 ? (
          <div className="grid gap-1 border-t border-[var(--border)] pt-3">
            <p className="text-sm font-semibold text-ink">{es ? "Para revisar con una persona" : "To review with a person"}</p>
            <ul className="list-disc pl-5 text-sm text-muted">{toVerify.map((q) => <li key={q.id}>{q.text[lang]}</li>)}</ul>
          </div>
        ) : null}
        {result.blockers.length > 0 ? (
          <div className="grid gap-1 border-t border-[var(--border)] pt-3">
            <p className="text-sm font-semibold text-ink">{es ? "Antes de enviarlo al cliente" : "Before it goes to the client"}</p>
            <ul className="list-disc pl-5 text-sm text-muted">{result.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

function activityStatus(status: string, lang: Lang) {
  const map: Record<string, [string, string]> = {
    pending_yield: ["Falta rendimiento", "Rate missing"],
    third_party: ["Lo hace otro", "Done by others"],
    pending_decision: ["Por decidir", "To decide"],
    administrative: ["Cargo administrativo", "Administrative"],
  };
  const pair = map[status];
  return pair ? pair[lang === "es" ? 0 : 1] : status;
}

function QuestionField({ lang, q, value, onAnswer }: { lang: Lang; q: Question; value: string; onAnswer: (id: string, value: string) => void }) {
  const es = lang === "es";
  const id = `q-${q.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  const label = `${q.text[lang]}${q.required ? (es ? " (obligatoria)" : " (required)") : ""}`;
  if (q.kind === "decision" || q.id.startsWith("admin:")) {
    const options = q.id.startsWith("admin:")
      ? [["yes", es ? "Sí" : "Yes"], ["no", "No"]]
      : [["include", es ? "Incluir" : "Include"], ["exclude", es ? "Excluir" : "Exclude"], ["quote_separately", es ? "Cotizar aparte" : "Quote separately"]];
    return (
      <div className="grid gap-1">
        <Select id={id} label={label} className="min-h-11 text-base md:text-sm" value={value} onChange={(e) => onAnswer(q.id, e.target.value)} aria-describedby={`${id}-why`}>
          <option value="">{es ? "Sin responder" : "Not answered"}</option>
          {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        <p id={`${id}-why`} className="text-xs text-muted">{q.why[lang]}</p>
      </div>
    );
  }
  const unit = q.kind === "wait_time" ? (es ? "minutos" : "minutes") : (es ? "horas-persona" : "person-hours");
  return (
    <Input
      id={id}
      label={label}
      hint={`${q.why[lang]} (${unit})`}
      error={value.trim() !== "" && answerValue(q, value) === undefined
        ? (q.kind === "wait_time"
          ? (es ? "Escribe los minutos con un número, 0 o más." : "Enter the minutes as a number, 0 or more.")
          : (es ? "Escribe las horas-persona con un número mayor que 0." : "Enter the person-hours as a number above 0."))
        : undefined}
      inputMode="decimal"
      className="min-h-11 text-base md:text-sm"
      value={value}
      onChange={(e) => onAnswer(q.id, e.target.value)}
    />
  );
}
