"use client";

import { Badge, Card, FeedbackBanner, Input, MetricCard, Select } from "@/components/ui";
import { activityName, answerValue, headline, METHOD_LABEL, METHOD_REASON, money, moneyRows, summarize, threeValues, type Bilingual, type CrewMethod, type EstimateResult, type Lang, type Question } from "@/lib/restoration-estimate-screen";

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
  const head = headline(result, lang);
  const place = (zone: string | null) => zone ?? (es ? "toda la obra" : "whole job");
  const person = (id: string) => (es ? `Persona ${id.replace(/^T/, "")}` : `Person ${id.replace(/^T/, "")}`);
  const range = (d: { probable: number | null; conservative: number | null }) => (d.probable === null ? "—" : d.probable === d.conservative ? String(d.probable) : `${d.probable}–${d.conservative}`);
  const methods = (Object.keys(METHOD_LABEL) as CrewMethod[]);
  const days = (n: number) => `${n} ${es ? (n === 1 ? "jornada" : "jornadas") : (n === 1 ? "day" : "days")}`;

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          accent={!head.partial}
          label={head.label}
          value={head.value}
          sub={head.sub}
        />
        <MetricCard
          label={es ? "Duración" : "Duration"}
          value={s.days ? `${s.days.low}–${s.days.high} ${es ? "días" : "days"}` : "—"}
          sub={head.partial ? (es ? "Mínimo: faltan secados, horas o decisiones" : "Minimum: drying, hours or decisions are missing") : (es ? "Días de trabajo, probable a conservador" : "Workdays, probable to conservative")}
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
          ? `En el escenario conservador, ${s.daysNeedingApproval} día(s) pasan el tope propuesto. Necesitan autorización escrita del cliente antes de trabajarlos.`
          : `In the conservative case, ${s.daysNeedingApproval} day(s) go past the proposed cap. They need the client's written approval before work.`} />
      ) : null}
      {noHours.length > 0 ? (
        <FeedbackBanner type="warn" message={es
          ? `Resultado parcial: ${noHours.length} actividad(es) aún no tienen horas y no están en los días ni en el precio. Responde sus preguntas abajo y recalcula.`
          : `Partial result: ${noHours.length} activit(ies) have no hours yet and are not in the days or the price. Answer their questions below and recalculate.`} />
      ) : null}

      {hints.length > 0 ? (
        <Card as="section" className="grid gap-2">
          <h3 className="text-[1rem] font-semibold text-ink">{es ? "Qué revisar" : "What to review"}</h3>
          <ul className="grid gap-1 text-sm text-ink">{hints.map((h) => <li key={h.en} className="flex gap-2"><span aria-hidden className="text-[var(--warn)]">•</span>{h[lang]}</li>)}</ul>
        </Card>
      ) : null}

      {/* A plain section: Card does not forward aria attributes, and this region needs its name. */}
      <section aria-labelledby="three-values" className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h3 id="three-values" className="text-[1rem] font-semibold text-ink">{es ? "Plan, estimación y tope" : "Plan, estimate and cap"}</h3>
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
            <dt className="text-xs text-muted">{es ? "Tope propuesto" : "Proposed cap"}</dt>
            <dd className="text-lg font-semibold text-ink tabular-nums">{three.cap !== null ? days(three.cap) : (es ? "Sin tope" : "No cap")}</dd>
            <dd className="text-xs text-muted">{es ? "Es una propuesta. Más allá, cada jornada necesita autorización escrita." : "A proposal. Past it, each day needs written approval."}</dd>
          </div>
        </dl>
        <dl className="grid gap-2 border-t border-[var(--border)] pt-3 text-sm" data-testid="money-rows">
          {moneyRows(result, lang).map((m) => (
            <div key={m.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
              <dt className="font-medium text-ink">{m.label}</dt>
              <dd className={`text-right font-semibold tabular-nums ${m.tone === "bad" ? "text-[var(--error)]" : m.tone === "good" ? "text-[var(--ok)]" : "text-ink"}`}>{m.value}</dd>
              <dd className="col-span-2 text-xs text-muted">{m.note}</dd>
            </div>
          ))}
        </dl>
        {plan && plan.charge === null ? <p className="text-sm text-muted">{es ? "Escribe el precio por día para ver cobro y margen." : "Enter the daily price to see charge and margin."}</p> : null}
      </section>

      <Card as="section" className="grid gap-3">
        <h3 className="text-[1rem] font-semibold text-ink">{es ? "Escenarios" : "Scenarios"}</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <caption className="sr-only">{es ? "Días y precio por escenario" : "Days and price by scenario"}</caption>
            <thead className="text-[0.68rem] uppercase tracking-widest text-muted">
              <tr>
                <th scope="col" className="py-2 pr-3">{es ? "Escenario" : "Scenario"}</th>
                <th scope="col" className="py-2 pr-3 text-right">{es ? "Días" : "Days"}</th>
                <th scope="col" className="py-2 pr-3 text-right">{es ? "Horas-persona" : "Person-hours"}</th>
                <th scope="col" className="py-2 pr-3 text-right">{es ? "Se cobra" : "Billed"}</th>
                <th scope="col" className="py-2 text-right">{es ? "Fuera del tope" : "Past the cap"}</th>
              </tr>
            </thead>
            <tbody>
              {result.scenarios.map((sc) => (
                <tr key={sc.name} className="border-t border-[var(--border)]">
                  <th scope="row" className="py-2 pr-3 font-medium text-ink">{SCENARIO_LABEL[sc.name][lang]}</th>
                  <td className="py-2 pr-3 text-right tabular-nums">{sc.lowerBound ? (es ? `mín. ${sc.days}` : `min. ${sc.days}`) : sc.days}</td>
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
            <h3 className="text-[1rem] font-semibold text-ink">{es ? `Simulación de precio fijo: ${money(result.fixedPrice.price, lang)}` : `Fixed price simulation: ${money(result.fixedPrice.price, lang)}`}</h3>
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
            <h3 className="text-[1rem] font-semibold text-ink">{es ? "Comparar cuadrillas" : "Compare crews"}</h3>
            <p className="text-sm text-muted">{es ? "El mismo trabajo con más o menos personas y repartido de tres formas. Las personas añadidas usan la tarifa media." : "The same work with more or fewer people, split three ways. Added people use the average rate."}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <caption className="sr-only">{es ? "Días y costo probable por tamaño de cuadrilla y forma de reparto" : "Days and probable cost by crew size and split"}</caption>
              <thead className="text-[0.68rem] uppercase tracking-widest text-muted">
                <tr>
                  <th scope="col" className="py-2 pr-3">{es ? "Personas" : "People"}</th>
                  <th scope="col" className="py-2 pr-3 text-right">{es ? "Costo por día" : "Cost per day"}</th>
                  {methods.map((m) => <th key={m} scope="col" className="py-2 pr-3 text-right">{METHOD_LABEL[m].name[lang]}</th>)}
                </tr>
              </thead>
              <tbody>
                {result.crewComparison.map((o) => (
                  <tr key={o.crew} className="border-t border-[var(--border)] align-top">
                    <th scope="row" className="py-2 pr-3 font-medium text-ink">{o.crew}{o.current ? (es ? " (actual)" : " (current)") : ""}</th>
                    <td className="py-2 pr-3 text-right tabular-nums">{money(o.dayCost, lang)}</td>
                    {methods.map((m) => {
                      const x = o.methods?.find((y) => y.method === m);
                      return (
                        <td key={m} className="py-2 pr-3 text-right tabular-nums">
                          {x?.available && x.cost.probable !== null
                            ? <><span className="block text-ink">{range(x.days)} {es ? "días" : "days"}</span><span className="block text-xs text-muted">{money(x.cost.probable, lang)}</span></>
                            : <span className="text-xs text-muted">{x?.reason ? METHOD_REASON[x.reason][lang] : "—"}</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-0.5 text-xs text-muted">{methods.map((m) => <li key={m}><span className="font-medium text-ink">{METHOD_LABEL[m].name[lang]}:</span> {METHOD_LABEL[m].how[lang]}</li>)}</ul>
        </Card>
      ) : null}

      {result.blocked && result.blocked.length > 0 ? (
        <section aria-labelledby="blocked-work" className="grid gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.07] p-5">
          <h3 id="blocked-work" className="text-[1rem] font-semibold text-ink">{es ? "Trabajo detenido" : "Work on hold"}</h3>
          <p className="text-sm text-muted">{es ? "No se programa hasta confirmar lo que falta." : "It is not scheduled until what is missing is confirmed."}</p>
          <ul className="grid gap-2 text-sm">
            {result.blocked.map((b) => (
              <li key={`${b.activity}-${b.zone ?? ""}`} className="grid gap-0.5 border-t border-amber-500/20 pt-2">
                <span className="text-ink">{activityName(b.activity, lang)} · {place(b.zone)} · {num(b.hours)} h</span>
                <span className="text-xs text-[var(--warn)]">{b.text[lang]}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {result.plan && result.plan.length > 0 ? (
        <Card as="section" className="grid gap-2">
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-[1rem] font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">{es ? `Plan diario por persona (${result.plan.length} ${result.plan.length === 1 ? "día" : "días"}, escenario probable)` : `Daily plan by person (${result.plan.length} ${result.plan.length === 1 ? "day" : "days"}, probable case)`}</summary>
            <p className="mt-1 text-xs text-muted">{es ? "Solo consulta. No crea tareas: el seguimiento se hace en las aplicaciones del trabajador y del supervisor." : "View only. It creates no tasks: follow-up happens in the worker and supervisor apps."}</p>
            <ol className="mt-3 grid gap-3" data-testid="daily-plan">
              {result.plan.map((d) => (
                <li key={d.day} className={`grid gap-2 rounded-lg border p-3 text-sm ${d.withinPlan === false ? "border-dashed border-amber-500/40" : "border-[var(--border)]"}`}>
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">{es ? `Día ${d.day}` : `Day ${d.day}`}{d.withinPlan === false ? <Badge variant="warn">{es ? "Fuera de tu plan" : "Outside your plan"}</Badge> : null}</p>
                  {d.workers.filter((w) => w.tasks.length).map((w) => (
                    <div key={w.worker} className="grid gap-1">
                      <p className="text-ink">{person(w.worker)} <span className="text-muted">· {num(w.hours)} h</span></p>
                      <ol className="grid gap-0.5 border-l border-[var(--border)] pl-3 text-muted">
                        {w.tasks.map((t, i) => <li key={i} className="flex flex-wrap justify-between gap-x-3"><span>{activityName(t.activity, lang)} · {place(t.zone)}</span><span className="tabular-nums">{num(t.hours)} h</span></li>)}
                      </ol>
                    </div>
                  ))}
                </li>
              ))}
            </ol>
          </details>
          {result.outsidePlan && result.outsidePlan.personHours > 0 ? (
            <div className="grid gap-1 border-t border-[var(--border)] pt-3 text-sm" data-testid="outside-plan">
              <p className="font-semibold text-ink">{es ? `Fuera de tu plan: ${num(result.outsidePlan.personHours)} horas-persona, ${days(result.outsidePlan.days)} más` : `Outside your plan: ${num(result.outsidePlan.personHours)} person-hours, ${days(result.outsidePlan.days)} more`}</p>
              <ul className="grid gap-0.5 text-muted">{result.outsidePlan.tasks.map((t) => <li key={`${t.activity}-${t.zone ?? ""}`}>{activityName(t.activity, lang)} · {place(t.zone)} · {num(t.hours)} h</li>)}</ul>
            </div>
          ) : null}
        </Card>
      ) : null}

      <Card as="section" className="grid gap-3">
        <h3 className="text-[1rem] font-semibold text-ink">{es ? "Actividades" : "Activities"}</h3>
        <ul className="grid gap-2">
          {result.activities.filter((a) => a.quantity > 0 || (a.doneQuantity ?? 0) > 0).map((a) => (
            <li key={a.key} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2 text-sm">
              <span className="min-w-0 break-words text-ink">{activityName(a.key, lang)}</span>
              <span className="flex flex-wrap items-center gap-2 text-muted">
                {a.quantity > 0 ? <span className="tabular-nums">{num(a.quantity)} {a.unit}</span> : null}
                {(a.doneQuantity ?? 0) > 0 ? <Badge variant="success">{es ? `Ya hecho: ${num(a.doneQuantity!)} ${a.unit}` : `Already done: ${num(a.doneQuantity!)} ${a.unit}`}</Badge> : null}
                {typeof a.hours === "number"
                  ? <span className="tabular-nums">· {num(a.hours)} {es ? "h-persona" : "person-h"}</span>
                  : a.status === "done" ? null : <Badge variant={a.status === "pending_yield" ? "warn" : "default"}>{activityStatus(a.status, lang)}</Badge>}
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
          <h3 className="text-[1rem] font-semibold text-ink">{es ? "Preguntas pendientes" : "Open questions"}</h3>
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
        {(result.review ?? []).length > 0 ? (
          <div className="grid gap-1 border-t border-[var(--border)] pt-3">
            <p className="text-sm font-semibold text-ink">{es ? "Antes de enviarlo al cliente" : "Before it goes to the client"}</p>
            <ul className="list-disc pl-5 text-sm text-muted">{result.review!.map((b) => <li key={b.en}>{b[lang]}</li>)}</ul>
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
        <Select id={id} label={label} className="min-h-11 text-[1rem] md:text-sm" value={value} onChange={(e) => onAnswer(q.id, e.target.value)} aria-describedby={`${id}-why`}>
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
      className="min-h-11 text-[1rem] md:text-sm"
      value={value}
      onChange={(e) => onAnswer(q.id, e.target.value)}
    />
  );
}
