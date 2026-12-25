"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Calculator, ExternalLink, FileText, Plus, Save, ScanText, Trash2 } from "lucide-react";
import { Badge, Button, Card, FeedbackBanner, Input, MetricCardSkeleton, RowSkeleton, Select, Textarea } from "@/components/ui";
import { useLanguage } from "@/lib/language-context";
import {
  answersFrom,
  reviewHints,
  errorFromStatus,
  estimateBody,
  INITIAL_CREW,
  INITIAL_PLAN,
  linesFromScan,
  MAX_CREW,
  MAX_DOCUMENTS,
  MAX_PDF_BYTES,
  METHOD_LABEL,
  missingForPlan,
  money,
  planBody,
  scanSummary,
  validateEstimate,
  validatePlan,
  type CrewDraft,
  type CrewMethod,
  type DraftLine,
  type EstimateResult,
  type FieldErrors,
  type PlanDraft,
  type ScanResponse,
  type ScreenError,
} from "@/lib/restoration-estimate-screen";
import { ScopeLinesEditor } from "./ScopeLinesEditor";
import { EstimateResultView } from "./EstimateResultView";

type Access = "ok" | "not_pro" | "signed_out";
type Doc = {
  id: string;
  file: File;
  url: string;
  /** Storage key once the file is uploaded (for reading it or keeping it on the plan). */
  key?: string;
  upload: "waiting" | "uploading" | "kept" | "failed";
  read: "idle" | "reading" | "done" | "failed";
  readNotes?: string[];
  readError?: ScreenError;
};
type Saved = { projectId: string };

/** POST to a same-origin proxy. Returns the data or a ScreenError; never throws. */
async function post<T>(path: string, body: unknown): Promise<{ data: T } | { error: ScreenError }> {
  try {
    const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    const json = (await res.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
    if (!res.ok) return { error: errorFromStatus(res.status, json?.error?.message) };
    return { data: json?.data as T };
  } catch {
    return { error: errorFromStatus(0) };
  }
}

/** Uploads a PDF to this organization's storage: presign, then PUT. Returns its key. */
async function uploadPdf(file: File): Promise<{ key: string } | { error: ScreenError }> {
  const presign = await post<{ key: string }>("/api/semse/evidence/presign", {
    filename: file.name, contentType: "application/pdf", fileSizeBytes: file.size, source: "local_device",
  });
  if ("error" in presign) return presign;
  const key = presign.data?.key;
  if (!key) return { error: errorFromStatus(500) };
  try {
    const put = await fetch("/api/semse/uploads/files/" + key.split("/").map(encodeURIComponent).join("/"), {
      method: "PUT", headers: { "content-type": "application/pdf" }, body: file,
    });
    if (!put.ok) return { error: errorFromStatus(put.status) };
  } catch {
    return { error: errorFromStatus(0) };
  }
  return { key };
}

/** Keeps an uploaded PDF on the saved plan. */
async function attachDocument(projectId: string, key: string, filename: string): Promise<boolean> {
  const attach = await post("/api/semse/buildops/projects/" + encodeURIComponent(projectId) + "/source-documents", { key, filename });
  return !("error" in attach);
}

export function RestorationEstimateScreen({ access, writes }: { access: Access; writes: boolean }) {
  const { language } = useLanguage();
  const lang = language === "en" ? "en" : "es";
  const es = lang === "es";

  const [docs, setDocs] = useState<Doc[]>([]);
  const [docError, setDocError] = useState<string | null>(null);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [crew, setCrew] = useState<CrewDraft>(INITIAL_CREW);
  const [typedAnswers, setTypedAnswers] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [submitted, setSubmitted] = useState(false);

  const [calc, setCalc] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [result, setResult] = useState<EstimateResult | null>(null);
  const [calcError, setCalcError] = useState<ScreenError | null>(null);
  const [computedFrom, setComputedFrom] = useState<string | null>(null);
  const [askedQuestions, setAskedQuestions] = useState<EstimateResult["questions"]>([]);

  const [plan, setPlan] = useState<PlanDraft>(INITIAL_PLAN);
  const [planTouched, setPlanTouched] = useState(false);
  const [save, setSave] = useState<"idle" | "saving" | "error">("idle");
  const [saveError, setSaveError] = useState<ScreenError | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  /** A daily price the document itself states, offered (never filled in) for the professional to accept. */
  const [rateHint, setRateHint] = useState<{ amount: number; page: number } | null>(null);

  const resultRef = useRef<HTMLHeadingElement>(null);

  // Object URLs for "open the PDF" are released when the page goes away.
  const docsRef = useRef(docs);
  useEffect(() => { docsRef.current = docs; }, [docs]);
  useEffect(() => () => docsRef.current.forEach((d) => URL.revokeObjectURL(d.url)), []);

  // Answers come from every question asked so far, not only the latest result: once a question is answered
  // the server stops asking it, and dropping its answer would make the next estimate different (and the
  // screen permanently "changed") without the professional touching anything.
  const answers = useMemo(() => answersFrom(askedQuestions, typedAnswers), [askedQuestions, typedAnswers]);
  const errors: FieldErrors = useMemo(() => validateEstimate(lines, crew), [lines, crew]);
  const planErrors = useMemo(() => validatePlan(plan), [plan]);
  const currentKey = useMemo(() => (Object.keys(errors).length ? null : JSON.stringify(estimateBody(lines, crew, answers))), [errors, lines, crew, answers]);
  const stale = result !== null && currentKey !== computedFrom;
  const missing = result ? missingForPlan(result) : [];

  const show = (id: string) => (submitted || touched.has(id) ? errors[id]?.[lang] : undefined);
  const blur = (id: string) => setTouched((t) => (t.has(id) ? t : new Set(t).add(id)));

  if (access !== "ok") {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        <Card className="grid gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-ink">{es ? "Presupuesto de restauración" : "Restoration estimate"}</h1>
          <p className="text-sm text-muted">
            {access === "signed_out"
              ? (es ? "Entra con tu cuenta de profesional para preparar un presupuesto." : "Sign in with your professional account to prepare an estimate.")
              : (es ? "Esta herramienta es para profesionales. Si deberías tener acceso, pide a un administrador de tu organización que te asigne el rol de profesional." : "This tool is for professionals. If you should have access, ask an administrator of your organization to give you the professional role.")}
          </p>
          <div className="flex flex-wrap gap-2">
            {access === "signed_out"
              ? <Link href="/login" className="inline-flex min-h-11 items-center rounded-lg bg-[var(--brand-fill)] px-4 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">{es ? "Entrar" : "Sign in"}</Link>
              : <Link href="/buildops/projects" className="inline-flex min-h-11 items-center rounded-lg border border-[var(--border)] px-4 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">{es ? "Volver a BuildOps" : "Back to BuildOps"}</Link>}
          </div>
        </Card>
      </main>
    );
  }

  function addFiles(list: FileList | null) {
    if (!list) return;
    setDocError(null);
    const next = [...docs];
    for (const file of Array.from(list)) {
      if (next.length >= MAX_DOCUMENTS) { setDocError(es ? `Puedes adjuntar hasta ${MAX_DOCUMENTS} PDF. Quita uno para agregar otro.` : `You can attach up to ${MAX_DOCUMENTS} PDFs. Remove one to add another.`); break; }
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (!isPdf) { setDocError(es ? `"${file.name}" no es un PDF. Exporta el documento como PDF y vuelve a elegirlo.` : `"${file.name}" is not a PDF. Export the document as PDF and choose it again.`); continue; }
      if (file.size > MAX_PDF_BYTES) { setDocError(es ? `"${file.name}" pesa más de 12 MB. Divide el PDF o reduce su calidad.` : `"${file.name}" is over 12 MB. Split the PDF or lower its quality.`); continue; }
      next.push({ id: `${file.name}-${file.size}-${file.lastModified}`, file, url: URL.createObjectURL(file), upload: "waiting", read: "idle" });
    }
    setDocs(next);
  }

  function removeDoc(id: string) {
    const d = docs.find((x) => x.id === id);
    if (d) URL.revokeObjectURL(d.url);
    setDocs(docs.filter((x) => x.id !== id));
  }

  const patchDoc = (id: string, patch: Partial<Doc>) => setDocs((all) => all.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  /** Uploads the PDF if needed, has the server read it, and adds the lines below the ones already typed. */
  async function readDoc(doc: Doc) {
    if (doc.read === "reading") return;
    patchDoc(doc.id, { read: "reading", readError: undefined, readNotes: undefined });
    let key = doc.key;
    if (!key) {
      const up = await uploadPdf(doc.file);
      if ("error" in up) { patchDoc(doc.id, { read: "failed", readError: up.error }); return; }
      key = up.key;
      patchDoc(doc.id, { key });
    }
    const res = await post<ScanResponse>("/api/semse/tools/restoration/scan", { key });
    if ("error" in res || !res.data) {
      patchDoc(doc.id, { read: "failed", readError: "error" in res ? res.error : errorFromStatus(500) });
      return;
    }
    const scan = res.data;
    setLines((current) => [...current, ...linesFromScan(scan)]);
    patchDoc(doc.id, { read: "done", readNotes: scanSummary(scan, lang) });
    if (scan.dailyRates.length === 1) setRateHint(scan.dailyRates[0]);
  }

  async function calculate() {
    setSubmitted(true);
    const first = Object.keys(errors)[0];
    if (first) {
      // The messages only render once submitted is true: wait one frame so the first one exists.
      const target = first === "lines" ? "lines-error" : first === "crew" ? "crew-error" : first;
      requestAnimationFrame(() => document.getElementById(target)?.focus());
      return;
    }
    if (calc === "loading") return;
    const body = estimateBody(lines, crew, answers);
    const key = JSON.stringify(body);
    setCalc("loading");
    setCalcError(null);
    const res = await post<EstimateResult>("/api/semse/tools/restoration/estimate", body);
    if ("error" in res) {
      // The previous result stays on screen, marked as out of date: a failure is not "no estimate".
      setCalc("error");
      setCalcError(res.error);
      return;
    }
    setResult(res.data);
    setAskedQuestions((seen) => [...seen.filter((q) => !res.data.questions.some((n) => n.id === q.id)), ...res.data.questions]);
    setComputedFrom(key);
    setCalc("ready");
    requestAnimationFrame(() => resultRef.current?.focus());
  }

  async function savePlan() {
    setPlanTouched(true);
    if (save === "saving" || saved) return;
    if (stale || !result) { document.getElementById("calc-button")?.focus(); return; }
    if (planErrors.title || planErrors.clientName || planErrors.location || planErrors.description) {
      document.getElementById(Object.keys(planErrors)[0])?.focus();
      return;
    }
    if (missing.length) { document.getElementById("plan-missing")?.focus(); return; }
    setSave("saving");
    setSaveError(null);
    const res = await post<{ id: string }>("/api/semse/tools/restoration/plans", planBody(lines, crew, answers, plan));
    if ("error" in res || !res.data?.id) {
      setSave("error");
      setSaveError("error" in res ? res.error : errorFromStatus(500));
      return;
    }
    const projectId = res.data.id;
    setSaved({ projectId });
    setSave("idle");
    await uploadDocs(projectId, docsRef.current.filter((d) => d.upload !== "kept"));
  }

  /** A PDF already uploaded for reading is attached as it is; the others are uploaded first. */
  async function uploadDocs(projectId: string, pending: Doc[]) {
    for (const d of pending) {
      patchDoc(d.id, { upload: "uploading" });
      let key = d.key;
      if (!key) {
        const up = await uploadPdf(d.file);
        key = "error" in up ? undefined : up.key;
        if (key) patchDoc(d.id, { key });
      }
      const ok = key ? await attachDocument(projectId, key, d.file.name) : false;
      patchDoc(d.id, { upload: ok ? "kept" : "failed" });
    }
  }

  function startOver() {
    docs.forEach((d) => URL.revokeObjectURL(d.url));
    setDocs([]); setLines([]); setCrew(INITIAL_CREW); setTypedAnswers({}); setTouched(new Set()); setSubmitted(false);
    setCalc("idle"); setResult(null); setCalcError(null); setComputedFrom(null); setAskedQuestions([]);
    setPlan(INITIAL_PLAN); setPlanTouched(false); setSave("idle"); setSaveError(null); setSaved(null); setRateHint(null);
    window.scrollTo({ top: 0 });
  }

  const crewField = (key: keyof Omit<CrewDraft, "crewRates" | "crewMethod">, label: string, hint?: string) => (
    <Input
      id={key}
      label={label}
      hint={hint}
      inputMode="decimal"
      className="min-h-11 text-[16px] md:text-sm"
      value={crew[key]}
      error={show(key)}
      onBlur={() => blur(key)}
      onChange={(e) => setCrew({ ...crew, [key]: e.target.value })}
    />
  );

  const failedDocs = docs.filter((d) => d.upload === "failed");
  const uploading = docs.some((d) => d.upload === "uploading");

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-28 pt-8 sm:px-6 md:pb-8">
      <div className="grid gap-6">
        <div className="flex items-center justify-between gap-3">
          <Link href="/buildops/projects" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
            <ArrowLeft size={16} aria-hidden />
            {es ? "Proyectos" : "Projects"}
          </Link>
          <Badge variant="warn">{writes ? (es ? "Borrador: nada se envía" : "Draft: nothing is sent") : (es ? "Modo consulta" : "Consultation mode")}</Badge>
        </div>

        <section className="grid gap-2">
          <h1 className="text-3xl font-bold tracking-tight text-ink">{es ? "Presupuesto de restauración" : "Restoration estimate"}</h1>
          <p className="max-w-2xl text-sm text-muted">{es
            ? "Del documento de alcance a un presupuesto con días, precio, cuadrilla y preguntas pendientes. Se guarda como plan borrador: nada se envía al cliente desde aquí."
            : "From the scope document to an estimate with days, price, crew and open questions. It is saved as a draft plan: nothing is sent to the client from here."}</p>
        </section>

        {/* 1. Documents (needs writes: the PDF is uploaded and read on the server) */}
        {!writes ? (
          <Card as="section" className="grid gap-2">
            <h2 className="text-lg font-semibold text-ink">{es ? "1. Documento de alcance" : "1. Scope document"}</h2>
            <p className="text-sm text-muted">{es
              ? "En modo consulta no se suben ni se leen PDF y no se guarda nada. Pega las partidas en el paso 2 (CSV) o escríbelas."
              : "In consultation mode no PDF is uploaded or read and nothing is saved. Paste the lines in step 2 (CSV) or type them."}</p>
          </Card>
        ) : (
        <Card as="section" className="grid gap-3">
          <h2 className="text-lg font-semibold text-ink">{es ? "1. Documento de alcance" : "1. Scope document"}</h2>
          <p className="text-sm text-muted">{es
            ? "Adjunta el PDF escaneado (hasta 3) y pulsa «Leer partidas»: SEMSE las pasa al paso 2 para que las revises. El PDF se guarda con el plan y pasa a Evidencias cuando el plan se convierte en trabajo."
            : "Attach the scanned PDF (up to 3) and press “Read lines”: SEMSE puts them in step 2 for you to review. The PDF is kept with the plan and moves to Evidence when the plan becomes a job."}</p>
          {docs.length > 0 ? (
            <ul className="grid gap-2">
              {docs.map((d) => (
                <li key={d.id} className="grid gap-2 rounded-lg border border-[var(--border)] bg-[var(--raised)] p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 text-ink"><FileText size={16} aria-hidden /><span className="break-all">{d.file.name}</span></span>
                  <span className="flex items-center gap-2">
                    <span className="text-xs text-muted">{(d.file.size / 1_000_000).toFixed(1)} MB</span>
                    {d.upload === "kept" ? <Badge variant="success">{es ? "Guardado" : "Kept"}</Badge> : null}
                    {d.upload === "uploading" ? <Badge variant="info">{es ? "Subiendo…" : "Uploading…"}</Badge> : null}
                    {d.upload === "failed" ? <Badge variant="error">{es ? "No se subió" : "Not uploaded"}</Badge> : null}
                    <a href={d.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border)] px-3 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                      <ExternalLink size={14} aria-hidden />{es ? "Abrir" : "Open"}<span className="sr-only"> {d.file.name}</span>
                    </a>
                    {!saved && d.read !== "done" ? (
                      <Button type="button" variant="ghost" className="min-h-11" loading={d.read === "reading"} onClick={() => void readDoc(d)}>
                        <ScanText size={16} aria-hidden />
                        {d.read === "reading" ? (es ? "Leyendo…" : "Reading…") : d.read === "failed" ? (es ? "Volver a leer" : "Read again") : (es ? "Leer partidas" : "Read lines")}
                        <span className="sr-only"> {d.file.name}</span>
                      </Button>
                    ) : null}
                    {d.upload !== "kept" && d.upload !== "uploading" && d.read !== "reading" ? (
                      <button type="button" onClick={() => removeDoc(d.id)} aria-label={es ? `Quitar ${d.file.name}` : `Remove ${d.file.name}`} className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border)] text-muted hover:text-[var(--error)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                        <Trash2 size={16} aria-hidden />
                      </button>
                    ) : null}
                  </span>
                  </div>
                  <div aria-live="polite">
                    {d.read === "reading" ? <p className="text-xs text-muted">{es ? "Leyendo las páginas en el servidor. Un PDF de 20 páginas tarda cerca de un minuto; puedes seguir llenando la cuadrilla." : "Reading the pages on the server. A 20-page PDF takes about a minute; you can keep filling in the crew."}</p> : null}
                    {d.read === "done" && d.readNotes ? <ul className="grid gap-0.5 text-xs text-muted">{d.readNotes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
                  </div>
                  {d.read === "failed" && d.readError ? (
                    <p role="alert" className="text-xs text-[var(--error)]">
                      {d.readError.kind === "server" && d.readError.detail?.includes("not installed")
                        ? (es ? "Este servidor no tiene instalado el lector de PDF. Copia las partidas a mano en el paso 2." : "This server has no PDF reader installed. Copy the lines by hand in step 2.")
                        : d.readError.kind === "incomplete" && d.readError.detail
                          ? d.readError.detail
                          : d.readError.message[lang]}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {docs.length < MAX_DOCUMENTS && !saved ? (
            <label className="inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[var(--border-2)] px-4 text-sm text-ink focus-within:ring-2 focus-within:ring-brand">
              <Plus size={16} aria-hidden />
              {docs.length ? (es ? "Agregar otro PDF" : "Add another PDF") : (es ? "Elegir PDF" : "Choose PDF")}
              <input type="file" accept="application/pdf,.pdf" multiple className="sr-only" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
            </label>
          ) : null}
          {docError ? <p role="alert" className="text-sm text-[var(--error)]">{docError}</p> : null}
        </Card>
        )}

        {/* 2. Lines */}
        <Card as="section" className="grid gap-3">
          <h2 className="text-lg font-semibold text-ink">{es ? "2. Partidas" : "2. Scope lines"}</h2>
          <ScopeLinesEditor
            lang={lang}
            lines={lines}
            onChange={setLines}
            errorFor={show}
            onBlurField={blur}
            listError={submitted ? errors.lines?.[lang] : undefined}
          />
        </Card>

        {/* 3. Crew and price */}
        <Card as="section" className="grid gap-4">
          <div className="grid gap-1">
            <h2 className="text-lg font-semibold text-ink">{es ? "3. Cuadrilla y precio" : "3. Crew and price"}</h2>
            <p className="text-sm text-muted">{es
              ? "El pago por hora, la comida y el transporte son internos: sirven para el cálculo y no se guardan en el plan."
              : "Hourly pay, meals and transport are internal: they feed the calculation and are not saved in the plan."}</p>
          </div>
          <fieldset className="grid gap-3">
            <legend className="mb-2 text-[0.68rem] font-semibold uppercase tracking-widest text-muted">{es ? "Pago por hora de cada persona" : "Hourly pay of each person"}</legend>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {crew.crewRates.map((r, i) => (
                <div key={i} className="flex items-start gap-2">
                  <div className="flex-1">
                    <Input
                      id={`rate-${i}`}
                      label={es ? `Persona ${i + 1}` : `Person ${i + 1}`}
                      inputMode="decimal"
                      className="min-h-11 text-[16px] md:text-sm"
                      value={r}
                      error={show(`rate-${i}`)}
                      onBlur={() => blur(`rate-${i}`)}
                      onChange={(e) => setCrew({ ...crew, crewRates: crew.crewRates.map((x, j) => (j === i ? e.target.value : x)) })}
                    />
                  </div>
                  {crew.crewRates.length > 1 ? (
                    <button type="button" onClick={() => setCrew({ ...crew, crewRates: crew.crewRates.filter((_, j) => j !== i) })} aria-label={es ? `Quitar persona ${i + 1}` : `Remove person ${i + 1}`} className="mt-6 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] text-muted hover:text-[var(--error)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                      <Trash2 size={16} aria-hidden />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
            {crew.crewRates.length < MAX_CREW ? (
              <Button type="button" variant="ghost" className="min-h-11 w-fit" onClick={() => setCrew({ ...crew, crewRates: [...crew.crewRates, crew.crewRates[crew.crewRates.length - 1] ?? ""] })}>
                <Plus size={16} aria-hidden />{es ? "Agregar persona" : "Add person"}
              </Button>
            ) : null}
            {submitted && errors.crew ? <p id="crew-error" tabIndex={-1} className="text-sm text-[var(--error)]">{errors.crew[lang]}</p> : null}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-3">
            {crewField("hoursPerDay", es ? "Horas por día" : "Hours per day")}
            {crewField("meal", es ? "Comida por persona al día" : "Meal per person per day")}
            {crewField("transport", es ? "Transporte por día" : "Transport per day")}
          </div>
          <div className="grid gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-2">
            {crewField("dailyRate", es ? "Precio por día para el cliente" : "Daily price for the client", es ? "Lo que cobras por cada día de trabajo." : "What you bill per workday.")}
            {crewField("dayLimit", es ? "Tope propuesto de jornadas cobrables" : "Proposed cap of billable days", es ? "Es tu propuesta, no una aprobación. Pasado el tope, cada jornada necesita autorización escrita." : "Your proposal, not an approval. Past the cap, each day needs written approval.")}
          </div>
          <fieldset className="grid gap-3 border-t border-[var(--border)] pt-4">
            <legend className="mb-2 text-[0.68rem] font-semibold uppercase tracking-widest text-muted">{es ? "Tu plan (opcional)" : "Your plan (optional)"}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {crewField("plannedDays", es ? "Jornadas que planeas" : "Days you plan to work", es ? "Se compara con la estimación de SEMSE y el tope; no los cambia." : "Compared with SEMSE's estimate and the cap; it does not change them.")}
              <Select
                id="crewMethod"
                label={es ? "Cómo se reparte la cuadrilla" : "How the crew is split"}
                className="min-h-11 text-[16px] md:text-sm"
                value={crew.crewMethod}
                aria-describedby="crewMethod-how"
                onChange={(e) => setCrew({ ...crew, crewMethod: e.target.value as CrewMethod })}
              >
                {(Object.keys(METHOD_LABEL) as CrewMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m].name[lang]}</option>)}
              </Select>
              {crewField("fixedPrice", es ? "Simular precio fijo" : "Simulate a fixed price", es ? "Solo para ver el margen por escenario. No cambia la oferta." : "Only to see the margin per scenario. It does not change the offer.")}
            </div>
            <p id="crewMethod-how" className={errors.crewMethod ? "text-xs text-[var(--error)]" : "text-xs text-muted"}>{errors.crewMethod
              ? errors.crewMethod[lang]
              : `${METHOD_LABEL[crew.crewMethod].how[lang]} ${es ? "Solo cambia el plan diario." : "It only changes the daily plan."}`}</p>
          </fieldset>
          {rateHint && crew.dailyRate.trim() === "" ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
              <span>{es ? `El documento indica ${money(rateHint.amount, lang)} por día (página ${rateHint.page}).` : `The document states ${money(rateHint.amount, lang)} per day (page ${rateHint.page}).`}</span>
              <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => setCrew({ ...crew, dailyRate: String(rateHint.amount) })}>{es ? "Usar ese precio" : "Use that price"}</Button>
            </div>
          ) : null}
        </Card>

        {/* Calculate: primary until there is a current result. On a phone it sits above the app's bottom
            navigation. While this screen is open the floating assistant is smaller, so it does not cover
            the figures on the right, and on a phone it also stays above this bar. */}
        <style>{`
          @media (max-width: 1535px) { [data-testid="prometeo-fab"] { transform: scale(0.42); transform-origin: bottom right; } [data-testid="prometeo-fab"][data-fab-side="left"] { transform-origin: bottom left; } }
          @media (max-width: 767px) { [data-testid="prometeo-fab"] { bottom: calc(var(--app-bottom-nav, 0px) + 5.5rem) !important; } }
        `}</style>
        <div data-testid="calc-bar" className="fixed inset-x-0 bottom-[var(--app-bottom-nav,0px)] z-20 border-t border-[var(--border)] bg-[var(--bg)] p-3 md:static md:border-0 md:bg-transparent md:p-0">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-end gap-3">
            {stale && calc !== "loading" ? <p className="text-sm text-[var(--warn)]">{es ? "Cambiaste datos: recalcula para ver el resultado al día." : "You changed data: recalculate to see an up-to-date result."}</p> : null}
            <Button id="calc-button" type="button" size="lg" variant={result && !stale ? "ghost" : "primary"} loading={calc === "loading"} onClick={() => void calculate()} className="min-h-11 w-full md:w-auto">
              <Calculator size={16} aria-hidden />
              {calc === "loading" ? (es ? "Calculando…" : "Calculating…") : result ? (es ? "Recalcular" : "Recalculate") : (es ? "Calcular presupuesto" : "Calculate estimate")}
            </Button>
          </div>
        </div>

        {/* Result */}
        <section aria-live="polite" aria-busy={calc === "loading"} className="grid gap-4">
          <h2 ref={resultRef} tabIndex={-1} className="text-lg font-semibold text-ink focus:outline-none">
            {es ? "4. Resultado" : "4. Result"}
          </h2>
          {calc === "error" && calcError ? (
            <div role="alert" className="grid gap-2 rounded-xl border border-red-500/20 bg-red-500/[0.07] px-5 py-4">
              <p className="text-sm font-semibold text-[var(--error)]">{calcError.message[lang]}</p>
              {calcError.detail ? <p className="text-xs text-[var(--error)] opacity-80">{calcError.detail}</p> : null}
              {result ? <p className="text-xs text-muted">{es ? "Abajo sigue el último resultado, que ya no está al día." : "The last result is still below, but it is out of date."}</p> : null}
              {calcError.kind === "network" || calcError.kind === "server" ? (
                <Button type="button" variant="ghost" size="sm" className="min-h-11 w-fit" onClick={() => void calculate()}>{es ? "Reintentar" : "Try again"}</Button>
              ) : calcError.kind === "session" ? (
                <a href="/login" target="_blank" rel="noopener" className="text-sm font-semibold text-[var(--error)] underline">{es ? "Entrar en otra pestaña" : "Sign in in another tab"}</a>
              ) : null}
            </div>
          ) : null}
          {calc === "loading" && !result ? (
            <div className="grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><MetricCardSkeleton /><MetricCardSkeleton /><MetricCardSkeleton /><MetricCardSkeleton /></div>
              <RowSkeleton /><RowSkeleton />
            </div>
          ) : null}
          {calc === "idle" && !result ? (
            <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-sm text-muted">{es
              ? "Aquí verás el precio, los días, la cuadrilla y las preguntas pendientes cuando calcules."
              : "Price, days, crew and open questions show up here once you calculate."}</p>
          ) : null}
          {result ? (
            <div className={stale || calc === "loading" ? "opacity-60" : undefined}>
              <EstimateResultView lang={lang} result={result} hints={reviewHints(result, lines)} typedAnswers={typedAnswers} onAnswer={(id, v) => setTypedAnswers((a) => ({ ...a, [id]: v }))} />
            </div>
          ) : null}
        </section>

        {/* 5. Save (needs writes) */}
        {result && !writes ? (
          <Card as="section" className="grid gap-1">
            <h2 className="text-lg font-semibold text-ink">{es ? "5. Guardar" : "5. Save"}</h2>
            <p className="text-sm text-muted">{es ? "Guardar el borrador en BuildOps no está activo todavía. Este cálculo no se guarda ni se envía." : "Saving the draft to BuildOps is not active yet. This calculation is not saved or sent."}</p>
          </Card>
        ) : null}
        {result && writes ? (
          <Card as="section" className="grid gap-4">
            <div className="grid gap-1">
              <h2 className="text-lg font-semibold text-ink">{es ? "5. Guardar como plan borrador" : "5. Save as a draft plan"}</h2>
              <p className="text-sm text-muted">{es
                ? "Queda en BuildOps en estado «Estimando», sin trabajo creado y sin enviar nada al cliente. Guarda días, cantidades y precio por día; no guarda pagos por hora, comida, transporte ni costo interno."
                : "It stays in BuildOps as “Estimating”, with no job created and nothing sent to the client. It keeps days, quantities and the daily price; it does not keep hourly pay, meals, transport or internal cost."}</p>
            </div>

            {saved ? (
              <div className="grid gap-3">
                <FeedbackBanner type="success" message={es ? "Plan guardado como borrador." : "Plan saved as a draft."} />
                {uploading ? <p role="status" className="text-sm text-muted">{es ? "Subiendo los PDF al plan…" : "Uploading the PDFs to the plan…"}</p> : null}
                {failedDocs.length > 0 && !uploading ? (
                  <div role="alert" className="grid gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.07] p-4 text-sm text-[var(--warn)]">
                    <p>{es ? `El plan se guardó, pero ${failedDocs.length} PDF no se subió. El plan no tiene ese documento todavía.` : `The plan was saved, but ${failedDocs.length} PDF did not upload. The plan does not have that document yet.`}</p>
                    <Button type="button" variant="ghost" size="sm" className="min-h-11 w-fit" onClick={() => void uploadDocs(saved.projectId, failedDocs)}>{es ? "Reintentar subida" : "Retry upload"}</Button>
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Link href={`/buildops/projects/${encodeURIComponent(saved.projectId)}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--brand-fill)] px-4 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">
                    {es ? "Abrir el plan" : "Open the plan"}
                  </Link>
                  <Button type="button" variant="ghost" className="min-h-11" onClick={startOver}>{es ? "Preparar otro presupuesto" : "Prepare another estimate"}</Button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid gap-3 md:grid-cols-2">
                  <Input id="title" label={es ? "Nombre del plan" : "Plan name"} className="min-h-11 text-[16px] md:text-sm" maxLength={200} value={plan.title} error={planTouched ? planErrors.title?.[lang] : undefined} onBlur={() => setPlanTouched(true)} onChange={(e) => setPlan({ ...plan, title: e.target.value })} />
                  <Input id="clientName" label={es ? "Cliente" : "Client"} className="min-h-11 text-[16px] md:text-sm" maxLength={200} value={plan.clientName} error={planErrors.clientName?.[lang]} onChange={(e) => setPlan({ ...plan, clientName: e.target.value })} />
                  <Input id="location" label={es ? "Ubicación" : "Location"} className="min-h-11 text-[16px] md:text-sm" maxLength={200} value={plan.location} error={planErrors.location?.[lang]} onChange={(e) => setPlan({ ...plan, location: e.target.value })} />
                  <div className="md:col-span-2">
                    <Textarea id="description" label={es ? "Notas" : "Notes"} rows={3} className="text-[16px] md:text-sm" maxLength={2000} value={plan.description} error={planErrors.description?.[lang]} onChange={(e) => setPlan({ ...plan, description: e.target.value })} />
                  </div>
                </div>

                {missing.length > 0 ? (
                  <div id="plan-missing" tabIndex={-1} className="grid gap-1 rounded-xl border border-amber-500/20 bg-amber-500/[0.07] p-4 text-sm text-[var(--warn)] focus:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                    <p className="font-semibold">{es ? "Para guardar falta:" : "To save, add:"}</p>
                    <ul className="list-disc pl-5">{missing.map((m) => <li key={m.en}>{m[lang]}</li>)}</ul>
                    <p className="text-xs">{es ? "Complétalo arriba y recalcula." : "Fill it in above and recalculate."}</p>
                  </div>
                ) : null}
                {stale ? <p className="text-sm text-[var(--warn)]">{es ? "Recalcula antes de guardar, para guardar lo que ves." : "Recalculate before saving, so you save what you see."}</p> : null}
                {save === "error" && saveError ? (
                  <div role="alert" className="grid gap-1 rounded-xl border border-red-500/20 bg-red-500/[0.07] px-5 py-4">
                    <p className="text-sm font-semibold text-[var(--error)]">{saveError.message[lang]}</p>
                    {saveError.detail ? <p className="text-xs text-[var(--error)] opacity-80">{saveError.detail}</p> : null}
                  </div>
                ) : null}

                <div className="flex justify-end">
                  <Button type="button" size="lg" variant={stale ? "ghost" : "primary"} loading={save === "saving"} onClick={() => void savePlan()} className="min-h-11 w-full md:w-auto">
                    <Save size={16} aria-hidden />
                    {save === "saving" ? (es ? "Guardando…" : "Saving…") : (es ? "Guardar plan borrador" : "Save draft plan")}
                  </Button>
                </div>
              </>
            )}
          </Card>
        ) : null}
      </div>
    </main>
  );
}
