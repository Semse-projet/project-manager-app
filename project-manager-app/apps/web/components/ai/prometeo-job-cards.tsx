"use client";

import type { PrometeoJobCard, PrometeoJobCardAction } from "@semse/shared/prometeo-job-cards";
import { useLanguage } from "../../lib/language-context";

const VERIFY = /\[(?:VERIFICAR CON CLIENTE|VERIFY WITH CLIENT)\]/;

const KIND_KEY = {
  budget: "prometeo.jobCards.kind.budget",
  schedule: "prometeo.jobCards.kind.schedule",
  evidence: "prometeo.jobCards.kind.evidence",
  jobs: "prometeo.jobCards.kind.jobs",
} as const;

/** Tarjetas de obra encima de la respuesta. La tabla o el texto original siguen debajo. */
export function PrometeoJobCards({
  cards,
  onOpen,
  onPdf,
  onShare,
  onMutate,
}: {
  cards: PrometeoJobCard[];
  onOpen: (href: string) => void;
  onPdf: (title: string) => void;
  onShare: (text: string) => void;
  onMutate: (action: Extract<PrometeoJobCardAction, { requiresConfirmation: true }>) => void;
}) {
  const { t } = useLanguage();
  if (cards.length === 0) return null;
  return (
    <div data-testid="prometeo-job-cards" role="list" aria-label={t("prometeo.jobCards.aria")} style={{ display: "grid", gap: 8, marginBottom: 10 }}>
      {cards.map((card) => (
        <article
          key={card.id}
          role="listitem"
          data-testid="prometeo-job-card"
          style={{ border: "1px solid var(--border)", background: "var(--surface)", borderRadius: 12, padding: "10px 12px" }}
        >
          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--brand-dark)" }}>{t(KIND_KEY[card.kind])}</div>
          <h3 style={{ margin: "2px 0 8px", fontSize: 15, color: "var(--ink)" }}>{card.title}</h3>
          {card.facts.length > 0 ? (
            <dl style={{ margin: 0, display: "grid", gap: 4 }}>
              {card.facts.map((fact, index) => (
                <div key={`${card.id}-fact-${index}`} style={{ display: "grid", gridTemplateColumns: "minmax(88px, 34%) 1fr", gap: 8, fontSize: 13 }}>
                  <dt style={{ color: "var(--muted)", fontWeight: 700 }}>{fact.label}</dt>
                  <dd style={{ margin: 0, color: VERIFY.test(fact.value) ? "var(--warn)" : "var(--ink)" }}>{fact.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          <div role="group" aria-label={t("prometeo.jobCards.actions")} style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
            {card.actions.map((action) => (
              <button
                key={action.id}
                type="button"
                data-testid={`prometeo-job-card-${action.kind}`}
                aria-label={action.label}
                onClick={() => {
                  if (action.kind === "open_job") onOpen(action.href);
                  else if (action.kind === "export_pdf") onPdf(action.label);
                  else if (action.kind === "share_whatsapp") onShare(action.text);
                  else onMutate(action);
                }}
                style={{
                  border: "1px solid var(--border)",
                  background: action.requiresConfirmation ? "var(--accent-dim)" : "var(--raised)",
                  color: "var(--ink)",
                  borderRadius: 99,
                  padding: "6px 12px",
                  fontWeight: 800,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                {action.label}
              </button>
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}
