"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "../../lib/language-context";
import { declareExternalReview, fetchExternalReview, type ExternalReviewMethod, type ExternalReviewView } from "../semse-api";
import { Button, touchInputStyle } from "../../components/module-surface/ui";

/**
 * T-11 (core.daily-reports-external-review): la revisión del dueño hecha fuera de SEMSE.
 * Siempre se muestra como «declarada por» quien la registra; nunca como firma del dueño.
 * La UI no es control: la API exige gestor vigente y parte publicado.
 */
const COPY = {
  es: {
    title: "Revisión del dueño fuera de SEMSE",
    none: "Aún no se ha registrado.",
    declared: (label: string, method: string, on: string, by: string) =>
      `${label} revisó este parte ${method} el ${on}. Declarado en SEMSE por ${by}; no es una firma digital del dueño.`,
    methods: { IN_PERSON: "en persona", PHONE: "por teléfono", PAPER: "en papel", EMAIL: "por correo" } as Record<string, string>,
    method: "Cómo lo revisó",
    reviewedOn: "Fecha",
    label: "Quién (rol, sin nombre propio)",
    labelDefault: "Dueño de la empresa",
    note: "Nota (opcional)",
    save: "Registrar revisión del dueño",
    you: "ti"
  },
  en: {
    title: "Owner review outside SEMSE",
    none: "Not recorded yet.",
    declared: (label: string, method: string, on: string, by: string) =>
      `${label} reviewed this report ${method} on ${on}. Declared in SEMSE by ${by}; this is not the owner's digital signature.`,
    methods: { IN_PERSON: "in person", PHONE: "by phone", PAPER: "on paper", EMAIL: "by email" } as Record<string, string>,
    method: "How it was reviewed",
    reviewedOn: "Date",
    label: "Who (role, no personal name)",
    labelDefault: "Company owner",
    note: "Note (optional)",
    save: "Record owner review",
    you: "you"
  }
} as const;

export function ExternalReviewBox({ reportId, canDeclare, currentUserId }: { reportId: string; canDeclare: boolean; currentUserId?: string }) {
  const { language } = useLanguage();
  const c = COPY[language];
  const [review, setReview] = useState<ExternalReviewView | null>(null);
  const [method, setMethod] = useState<ExternalReviewMethod>("IN_PERSON");
  const [reviewedOn, setReviewedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [label, setLabel] = useState<string>(c.labelDefault);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchExternalReview(reportId)
      .then((value) => { if (alive) setReview(value); })
      .catch(() => { if (alive) setReview(null); });
    return () => { alive = false; };
  }, [reportId]);

  return (
    <div style={{ display: "grid", gap: 8, borderTop: "1px solid var(--line, #e5e7eb)", paddingTop: 12 }}>
      <strong style={{ fontSize: 14, color: "var(--ink)" }}>{c.title}</strong>
      {review ? (
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>
          {c.declared(
            review.reviewerLabel,
            c.methods[review.method] ?? review.method,
            review.reviewedOn,
            review.declaredByUserId === currentUserId ? c.you : review.declaredByUserId
          )}
          {review.note ? ` — ${review.note}` : ""}
        </p>
      ) : canDeclare ? (
        <form
          style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setError(null);
            declareExternalReview(reportId, { method, reviewedOn, reviewerLabel: label.trim(), ...(note.trim() ? { note: note.trim() } : {}) })
              .then(setReview)
              .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
              .finally(() => setBusy(false));
          }}
        >
          <select aria-label={c.method} value={method} onChange={(e) => setMethod(e.target.value as ExternalReviewMethod)} style={{ ...touchInputStyle, flex: "1 1 160px", width: "auto" }}>
            {(["IN_PERSON", "PHONE", "PAPER", "EMAIL"] as const).map((m) => (
              <option key={m} value={m}>{c.methods[m]}</option>
            ))}
          </select>
          <input type="date" aria-label={c.reviewedOn} value={reviewedOn} onChange={(e) => setReviewedOn(e.target.value)} style={{ ...touchInputStyle, flex: "1 1 160px", width: "auto" }} />
          <input type="text" aria-label={c.label} placeholder={c.label} maxLength={80} required value={label} onChange={(e) => setLabel(e.target.value)} style={{ ...touchInputStyle, flex: "1 1 200px", width: "auto" }} />
          <input type="text" aria-label={c.note} placeholder={c.note} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} style={{ ...touchInputStyle, flex: "1 1 100%", width: "auto" }} />
          <Button type="submit" size="touch" disabled={busy}>{c.save}</Button>
          {error ? <span style={{ flex: "1 1 100%", fontSize: 13, color: "var(--error)" }}>{error}</span> : null}
        </form>
      ) : (
        <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{c.none}</p>
      )}
    </div>
  );
}
