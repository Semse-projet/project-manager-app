export type InlineActionKind = "open_evidence" | "upload_evidence" | "approve_milestone" | "send_client_message" | "propose_release";

export type InlineActionIntent = {
  kind: InlineActionKind;
  milestoneId: string | null;
  body: string | null;
  english: boolean;
};

const MILESTONE_ID = /(?:hito|milestone)\s+([A-Za-z0-9_.:-]{2,64})/i;

function plain(message: string): string {
  return message.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** Clasifica solo las cuatro operaciones pedidas. No ejecuta nada. */
export function classifyInlineAction(message: string): InlineActionIntent | null {
  const text = plain(message);
  if (!text.trim()) return null;
  const english = /\b(open|upload|approve|send|release|evidence|milestone|client|escrow|payment)\b/.test(text);
  const milestoneId = message.match(MILESTONE_ID)?.[1] ?? null;

  if (/liber\w* (el )?pago|release (the )?(escrow|payment)/.test(text)) {
    return { kind: "propose_release", milestoneId, body: null, english };
  }
  if (/(aprob\w*|aprueb\w*) (el )?hito|approve (the )?milestone/.test(text)) {
    return { kind: "approve_milestone", milestoneId, body: null, english };
  }
  if (/envi\w* (un )?mensaje (al )?cliente|send (a )?message to (the )?client/.test(text)) {
    const body = message.split(/cliente|client/i).slice(1).join(" ").replace(/^[:\s-]+/, "").trim().slice(0, 500) || null;
    return { kind: "send_client_message", milestoneId: null, body, english };
  }
  if (/sub\w* evidencia|upload evidence/.test(text)) {
    return { kind: "upload_evidence", milestoneId: null, body: null, english };
  }
  if (/abr\w* (la )?(pantalla de )?evidencia|open (the )?evidence/.test(text)) {
    return { kind: "open_evidence", milestoneId: null, body: null, english };
  }
  return null;
}
