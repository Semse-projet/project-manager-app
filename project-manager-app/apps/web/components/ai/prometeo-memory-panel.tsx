"use client";

import { useCallback, useEffect, useState } from "react";
import { deletePrometeoMemory, fetchPrometeoMemories, type PrometeoMemoryView } from "../../app/semse-api";
import { useLanguage } from "../../lib/language-context";

export function PrometeoMemoryPanel({ projectId }: { projectId?: string | null }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [memories, setMemories] = useState<PrometeoMemoryView[]>([]);

  const reload = useCallback(async () => {
    try {
      const data = await fetchPrometeoMemories(projectId);
      setMemories(data.memories ?? []);
    } catch {
      setMemories([]);
    }
  }, [projectId]);

  useEffect(() => {
    if (open) void reload();
  }, [open, reload]);

  return (
    <details
      open={open}
      onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
      style={{ margin: "8px 16px", color: "rgba(255,255,255,0.72)", fontSize: 13 }}
    >
      <summary style={{ cursor: "pointer" }}>{t("prometeo.memory.title")}</summary>
      <p style={{ margin: "8px 0", fontSize: 12, color: "rgba(255,255,255,0.45)" }}>{t("prometeo.memory.hint")}</p>
      {memories.length === 0 ? <p>{t("prometeo.memory.empty")}</p> : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
          {memories.map((memory) => (
            <li key={memory.id} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <span style={{ flex: 1 }}>{memory.text}</span>
              <button
                type="button"
                onClick={async () => {
                  await deletePrometeoMemory(memory.id);
                  setMemories((current) => current.filter((item) => item.id !== memory.id));
                }}
                style={{ background: "transparent", color: "#fecaca", border: "1px solid #7f1d1d", borderRadius: 8, padding: "4px 8px" }}
              >
                {t("prometeo.memory.delete")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
