"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { deletePrometeoMemory, fetchPrometeoMemories, type PrometeoMemoryView } from "../../app/semse-api";
import { useLanguage } from "../../lib/language-context";

export function PrometeoMemoryPanel({ onDeleted }: { onDeleted: () => void }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [memories, setMemories] = useState<PrometeoMemoryView[] | null>(null);

  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState<"deleted" | "deleteError" | null>(null);

  const loadVersion = useRef(0);
  const reload = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    setLoadError(false);
    try {
      const data = await fetchPrometeoMemories();
      if (loadVersion.current === version) setMemories(data.memories ?? []);
    } catch {
      if (loadVersion.current === version) setLoadError(true);
    } finally {
      if (loadVersion.current === version) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void reload();
  }, [open, reload]);

  async function remove(id: string) {
    setDeleting(true);
    setDeleteStatus(null);
    try {
      const result = await deletePrometeoMemory(id);
      if (!result.deleted) throw new Error("Memory not deleted");
      onDeleted();
      setMemories((current) => current?.filter((item) => item.id !== id) ?? null);
      setDeleteStatus("deleted");
      await reload();
    } catch {
      setDeleteStatus("deleteError");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <details
      open={open}
      onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
      style={{ margin: "8px 16px", color: "var(--ink)", fontSize: 13 }}
    >
      <summary style={{ cursor: "pointer", color: "var(--ink)" }}>{t("prometeo.memory.title")}</summary>
      <p style={{ margin: "8px 0", fontSize: 12, color: "var(--muted)" }}>{t("prometeo.memory.hint")}</p>
      {loading ? <p role="status">{t("prometeo.memory.loading")}</p> : null}
      {loadError ? <p role="alert">
        {t("prometeo.memory.loadError")}{" "}
        <button type="button" disabled={loading || deleting} onClick={() => void reload()}>{t("prometeo.memory.retry")}</button>
      </p> : null}
      {deleteStatus ? <p role={deleteStatus === "deleteError" ? "alert" : "status"}>{t(`prometeo.memory.${deleteStatus}`)}</p> : null}
      {!loading && !loadError && memories?.length === 0 ? <p>{t("prometeo.memory.empty")}</p> : null}
      {memories?.length ? (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
          {memories.map((memory) => (
            <li key={memory.id} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <span style={{ flex: 1 }}>{memory.text}</span>
              <button
                type="button"
                disabled={loading || deleting}
                onClick={() => void remove(memory.id)}
                style={{ background: "transparent", color: "var(--error)", border: "1px solid var(--error)", borderRadius: 8, padding: "4px 8px" }}
              >
                {t("prometeo.memory.delete")}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
