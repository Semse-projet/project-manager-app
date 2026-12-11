"use client";

import { useEffect, useState } from "react";
import { fetchNegativePrometeoFeedback } from "../../../semse-api";
import { useLanguage } from "../../../../lib/language-context";

type Row = { id: string; prompt: string; response: string; comment: string | null; model: string | null; createdAt: string };

export default function PrometeoFeedbackPage() {
  const { t } = useLanguage();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchNegativePrometeoFeedback()
      .then((data) => { if (!cancelled) setRows(data.feedback ?? []); })
      .catch(() => { if (!cancelled) setError("forbidden"); });
    return () => { cancelled = true; };
  }, []);

  return (
    <main style={{ padding: 24, display: "grid", gap: 16 }}>
      <h1>{t("prometeo.feedback.adminTitle")}</h1>
      {error ? <p>{t("prometeo.feedback.forbidden")}</p> : null}
      {rows && rows.length === 0 ? <p>{t("prometeo.feedback.empty")}</p> : null}
      {rows?.map((row) => (
        <article key={row.id} style={{ border: "1px solid #e5e7eb", borderRadius: 12, padding: 12 }}>
          <p><strong>{row.createdAt}</strong> {row.model ?? ""}</p>
          <p>{row.prompt}</p>
          <p>{row.response}</p>
          {row.comment ? <p>{row.comment}</p> : null}
        </article>
      ))}
    </main>
  );
}
