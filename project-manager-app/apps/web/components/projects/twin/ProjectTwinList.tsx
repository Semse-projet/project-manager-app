"use client";

import type { ProjectTwinModel } from "@/lib/project-twin/model";
import { STATE_MARK, STATE_TOKEN, formatAmount } from "./palette";

type Props = { model: ProjectTwinModel; selectedId: string | null; onSelect: (id: string | null) => void; nextId?: string | null };

const cell = { padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--border)", textAlign: "left" as const };

/** Lista equivalente al edificio, de arriba (último hito) hacia abajo (AC-PT-10). */
export default function ProjectTwinList({ model, selectedId, onSelect, nextId = null }: Props) {
  const rows = [...model.levels].reverse();
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <caption className="sr-only">Hitos de la obra en el orden del edificio</caption>
        <thead>
          <tr style={{ color: "var(--muted)" }}>
            <th scope="col" style={cell}>Nivel</th>
            <th scope="col" style={cell}>Hito</th>
            <th scope="col" style={cell}>Estado</th>
            <th scope="col" style={{ ...cell, textAlign: "right" }}>Monto</th>
            <th scope="col" style={{ ...cell, textAlign: "right" }}>Evidencias</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((level) => {
            const selected = level.id === selectedId;
            return (
              <tr key={level.id} style={{ background: selected ? "color-mix(in srgb, var(--brand) 12%, transparent)" : undefined }}>
                <td style={cell}>{level.sequence}</td>
                <td style={cell}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelect(level.id)}
                    style={{ minHeight: 32, padding: 0, border: "none", background: "transparent", color: "var(--ink)", fontWeight: 700, fontSize: 13, cursor: "pointer", textAlign: "left" }}
                  >
                    {level.title}
                  </button>
                  {level.id === nextId && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 800, color: "var(--brand)" }}>→ Siguiente</span>}
                </td>
                <td style={{ ...cell, color: STATE_TOKEN[level.state], fontWeight: 700 }}>
                  {STATE_MARK[level.state]} {level.label}
                </td>
                <td style={{ ...cell, textAlign: "right" }}>{formatAmount(level.amount)}</td>
                <td style={{ ...cell, textAlign: "right" }}>{level.evidenceCount ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
