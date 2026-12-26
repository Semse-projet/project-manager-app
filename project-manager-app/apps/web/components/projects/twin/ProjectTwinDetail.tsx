"use client";

import Link from "next/link";
import type { TwinLevel } from "@/lib/project-twin/model";
import { STATE_MARK, STATE_TOKEN, formatAmount } from "./palette";

export default function ProjectTwinDetail({ level, isNext = false, anchorPrefix }: { level: TwinLevel | null; isNext?: boolean; anchorPrefix?: string }) {
  if (!level) {
    return (
      <aside aria-live="polite" style={{ padding: 14, borderRadius: 12, border: "1px dashed var(--border)", fontSize: 13, color: "var(--muted)" }}>
        Selecciona un nivel para ver el detalle del hito.
      </aside>
    );
  }
  const rows: Array<[string, string]> = [
    ["Estado", `${STATE_MARK[level.state]} ${level.label}`],
    ["Monto", formatAmount(level.amount)],
    ["Evidencias", level.evidenceCount == null ? "—" : String(level.evidenceCount)],
  ];
  return (
    <aside aria-live="polite" aria-label={`Detalle del hito ${level.title}`} style={{ padding: 14, borderRadius: 12, border: "1px solid var(--border)", background: "var(--bg)", borderLeft: `4px solid ${STATE_TOKEN[level.state]}` }}>
      <p style={{ margin: 0, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" }}>
        Nivel {level.sequence}{isNext ? " · → Siguiente" : ""}
      </p>
      <h3 style={{ margin: "2px 0 10px", fontSize: 16, fontWeight: 800, color: "var(--ink)" }}>{level.title}</h3>
      <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 14px", margin: 0, fontSize: 13 }}>
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt style={{ color: "var(--muted)" }}>{k}</dt>
            <dd style={{ margin: 0, color: "var(--ink)", fontWeight: 600 }}>{v}</dd>
          </div>
        ))}
      </dl>
      {anchorPrefix ? (
        <a href={`#${anchorPrefix}${level.id}`} style={{ display: "inline-flex", alignItems: "center", minHeight: 44, marginTop: 8, fontSize: 14, fontWeight: 700, color: "var(--brand)" }}>
          Ir a este hito
        </a>
      ) : (
        <Link href="/client/milestones" style={{ display: "inline-block", marginTop: 12, fontSize: 13, fontWeight: 700, color: "var(--brand)" }}>
          Ver hitos y pagos
        </Link>
      )}
    </aside>
  );
}
