"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  deletePrometeoConversation,
  fetchPrometeoConversation,
  fetchPrometeoConversations,
  renamePrometeoConversation,
  type PrometeoConversationDetail,
  type PrometeoConversationSummary,
} from "../../app/semse-api";
import { useLanguage } from "../../lib/language-context";

export function PrometeoHistoryPanel({
  activeId,
  projectTitle,
  onOpen,
  onNew,
  onDeletedActive,
}: {
  activeId: string | null;
  projectTitle: (projectId: string | null) => string;
  onOpen: (conversation: PrometeoConversationDetail) => void;
  onNew: () => void;
  onDeletedActive: () => void;
}) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [conversations, setConversations] = useState<PrometeoConversationSummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [status, setStatus] = useState<"deleted" | "renamed" | "error" | null>(null);
  const loadVersion = useRef(0);

  const reload = useCallback(async (search = "") => {
    const version = ++loadVersion.current;
    setLoading(true);
    setLoadError(false);
    try {
      const data = await fetchPrometeoConversations(search);
      if (loadVersion.current === version) setConversations(data.conversations ?? []);
    } catch {
      if (loadVersion.current === version) setLoadError(true);
    } finally {
      if (loadVersion.current === version) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void reload();
  }, [open, reload]);

  async function openConversation(id: string) {
    setBusy(true);
    setStatus(null);
    try {
      const data = await fetchPrometeoConversation(id);
      onOpen(data.conversation);
      setOpen(false);
    } catch {
      setStatus("error");
    } finally {
      setBusy(false);
    }
  }

  async function rename(id: string, currentTitle: string) {
    const next = window.prompt(t("prometeo.history.renamePrompt"), currentTitle);
    const trimmed = next?.trim();
    if (!trimmed) return;
    setBusy(true);
    setStatus(null);
    try {
      await renamePrometeoConversation(id, trimmed);
      setStatus("renamed");
      await reload(query);
    } catch {
      setStatus("error");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm(t("prometeo.history.deleteConfirm"))) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await deletePrometeoConversation(id);
      if (!result.deleted) throw new Error("Conversation not deleted");
      if (activeId === id) onDeletedActive();
      setStatus("deleted");
      await reload(query);
    } catch {
      setStatus("error");
    } finally {
      setBusy(false);
    }
  }

  const locale = language === "en" ? "en" : "es";

  return (
    <details
      open={open}
      onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
      style={{ margin: "8px 16px", color: "var(--ink)", fontSize: 13 }}
    >
      <summary style={{ cursor: "pointer", color: "var(--ink)" }}>{t("prometeo.history.title")}</summary>
      <p style={{ margin: "8px 0", fontSize: 12, color: "var(--muted)" }}>{t("prometeo.history.hint")}</p>
      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("prometeo.history.search")}
          aria-label={t("prometeo.history.search")}
          style={{ flex: 1, border: "1px solid var(--border)", borderRadius: 8, padding: "6px 8px", background: "var(--raised)", color: "var(--ink)" }}
        />
        <button type="button" disabled={loading || busy} onClick={() => void reload(query)}>{t("prometeo.history.searchAction")}</button>
        <button type="button" disabled={busy} onClick={onNew}>{t("prometeo.history.new")}</button>
      </div>
      {loading ? <p role="status">{t("prometeo.history.loading")}</p> : null}
      {loadError ? <p role="alert">
        {t("prometeo.history.loadError")}{" "}
        <button type="button" disabled={loading || busy} onClick={() => void reload()}>{t("prometeo.history.retry")}</button>
      </p> : null}
      {status ? <p role={status === "error" ? "alert" : "status"}>{t(`prometeo.history.${status}`)}</p> : null}
      {!loading && !loadError && conversations?.length === 0 ? <p>{t("prometeo.history.empty")}</p> : null}
      {conversations?.length ? (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
          {conversations.map((conversation) => (
            <li key={conversation.id} style={{ display: "grid", gap: 4, border: "1px solid var(--border)", borderRadius: 10, padding: 8, background: conversation.id === activeId ? "var(--accent-dim)" : "transparent" }}>
              <button type="button" disabled={busy} onClick={() => void openConversation(conversation.id)} style={{ textAlign: "left", background: "transparent", border: "none", color: "var(--ink)", cursor: "pointer", fontWeight: 700 }}>
                {conversation.title}
              </button>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>
                {new Date(conversation.updatedAt).toLocaleString(locale)}
                {(() => {
                  const label = conversation.projectId ? projectTitle(conversation.projectId).trim() : "";
                  return label ? ` · ${label}` : "";
                })()}
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" disabled={busy} onClick={() => void rename(conversation.id, conversation.title)}>{t("prometeo.history.rename")}</button>
                <button type="button" disabled={busy} onClick={() => void remove(conversation.id)} style={{ color: "var(--error)" }}>{t("prometeo.history.delete")}</button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
