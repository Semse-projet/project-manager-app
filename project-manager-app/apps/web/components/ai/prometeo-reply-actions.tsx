"use client";

import { FileDown } from "lucide-react";
import { canonicalPrometeoMessage } from "@semse/shared/prometeo-message";
import type { PrometeoPdfInput } from "@semse/shared/prometeo-pdf";
import { useLanguage } from "../../lib/language-context";
import { PrometeoCopyAsMenu, prometeoIconButtonStyle } from "../../app/components/prometeo/PrometeoCopyAsMenu";
import { PrometeoFeedbackBar } from "./prometeo-feedback-bar";
import type { PrometeoOperationalContext } from "../../app/semse-api";

export const PROMETEO_REPLY_ACTIONS_MIN_HEIGHT = 32;

export function PrometeoReplyActions({
  text,
  feedback,
  pdf,
  onPdf,
}: {
  text: string;
  feedback?: { prompt: string; model?: string; context?: PrometeoOperationalContext };
  pdf: Omit<PrometeoPdfInput, "title" | "body">;
  onPdf: (input: PrometeoPdfInput) => void;
}) {
  const { t } = useLanguage();
  const pdfLabel = t("prometeo.pdf.reply");

  return (
    <div
      role="toolbar"
      aria-label={t("prometeo.actions.row")}
      data-testid="prometeo-reply-actions"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 6,
        marginTop: 8,
        minHeight: PROMETEO_REPLY_ACTIONS_MIN_HEIGHT,
      }}
    >
      <PrometeoCopyAsMenu text={text} />
      <button
        type="button"
        aria-label={pdfLabel}
        title={pdfLabel}
        onClick={() => onPdf({ title: pdfLabel, body: canonicalPrometeoMessage(text).plain, ...pdf })}
        style={prometeoIconButtonStyle}
      >
        <FileDown size={15} aria-hidden />
      </button>
      {feedback ? <PrometeoFeedbackBar compact feedback={feedback} response={text} /> : null}
    </div>
  );
}

export function PrometeoReplyActionsSlot({ reserved }: { reserved: boolean }) {
  if (!reserved) return null;
  return <div aria-hidden data-testid="prometeo-reply-actions-slot" style={{ minHeight: PROMETEO_REPLY_ACTIONS_MIN_HEIGHT, marginTop: 8 }} />;
}
