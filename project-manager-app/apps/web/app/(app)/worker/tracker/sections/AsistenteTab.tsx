"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Bot, Lock, RotateCcw, Send, Sparkles, Trash2, User } from "lucide-react";
import { useLanguage } from "../../../../../lib/language-context";
import { useCurrentUser } from "../../../../../hooks/useCurrentUser";
import { sendLaborChatMessage } from "../../../labor-api";
import { fieldInput, sectionCard } from "./trackerUi";
import {
  answerCronosPrompt,
  answerCronosTurn,
  buildCronosSnapshot,
  createCronosThreadId,
  cronosOfflineNotice,
  cronosStorageKeys,
  interpretCronosQuestion,
  isNearBottom,
  mergeHydratedMessages,
  parseCronosMessage,
  parseStoredCronosMessages,
  removeLegacyCronosKeys,
  shouldAppendUserTurn,
  type CronosAnswerId,
  type CronosBlock,
  type CronosChatMessage,
  type CronosFacts,
  type CronosInline,
  type CronosLocale,
} from "./cronosConversation";

export type { CronosFacts };

const EMPTY_FACTS: CronosFacts = {
  weekMinutes: null,
  weekEntries: null,
  weekChangePercent: null,
  weekFrom: null,
  weekTo: null,
  monthMinutes: null,
  monthEntries: null,
  monthFrom: null,
  monthTo: null,
  monthByDay: [],
  monthKnown: false,
  weekKnown: false,
  liveTimer: null,
  timerKnown: false,
  pendingManual: [],
};

export function AsistenteTab({ facts = EMPTY_FACTS }: { facts?: CronosFacts }) {
  const { language, t } = useLanguage();
  const locale: CronosLocale = language === "en" ? "en" : "es";
  const { user, loading: userLoading } = useCurrentUser();
  const [messages, setMessages] = useState<CronosChatMessage[]>([]);
  const [threadId, setThreadId] = useState("");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const mountedRef = useRef(true);
  const factsRef = useRef(facts);
  const hydratedRef = useRef(false);
  const loadedOwnerRef = useRef<string | undefined>(undefined);
  factsRef.current = facts;
  hydratedRef.current = hydrated;
  const snapshot = useMemo(() => buildCronosSnapshot(facts, new Date()), [facts]);

  const prompts = useMemo(() => ([
    { id: "today" as const, label: t("cronos.prompt.today") },
    { id: "week" as const, label: t("cronos.prompt.week") },
    { id: "month" as const, label: t("cronos.prompt.month") },
    { id: "projects-week" as const, label: t("cronos.prompt.projectsWeek") },
    { id: "last-entry" as const, label: t("cronos.prompt.lastEntry") },
    {
      id: "active" as const,
      label: snapshot.timer ? t("cronos.prompt.activeRunning") : t("cronos.prompt.activeIdle"),
    },
  ]), [snapshot.timer, t]);

  useEffect(() => {
    mountedRef.current = true;
    document.documentElement.dataset.cronosComposer = "open";
    return () => {
      mountedRef.current = false;
      delete document.documentElement.dataset.cronosComposer;
    };
  }, []);

  useEffect(() => {
    if (userLoading) return;
    const ownerId = user?.id ?? "";
    const switchingAccount = loadedOwnerRef.current !== undefined && loadedOwnerRef.current !== ownerId;
    const keys = cronosStorageKeys(user?.id);
    try {
      removeLegacyCronosKeys(window.localStorage);
    } catch {
      // localStorage no disponible: la conversación sigue en memoria.
    }
    if (!keys) {
      setMessages((current) => (switchingAccount ? [] : mergeHydratedMessages([], current)));
      setThreadId((current) => (switchingAccount ? createCronosThreadId() : current || createCronosThreadId()));
      loadedOwnerRef.current = ownerId;
      setHydrated(true);
      return;
    }
    try {
      const stored = parseStoredCronosMessages(window.localStorage.getItem(keys.messages));
      setMessages((current) => (switchingAccount ? stored : mergeHydratedMessages(stored, current)));
      const storedThread = window.localStorage.getItem(keys.thread);
      setThreadId((current) => {
        if (storedThread && storedThread.trim()) return storedThread;
        if (switchingAccount) return createCronosThreadId();
        return current || createCronosThreadId();
      });
    } catch {
      if (switchingAccount) setMessages([]);
      setThreadId((current) => (switchingAccount ? createCronosThreadId() : current || createCronosThreadId()));
    }
    loadedOwnerRef.current = ownerId;
    setHydrated(true);
  }, [user?.id, userLoading]);

  useEffect(() => {
    if (!hydrated) return;
    const keys = cronosStorageKeys(user?.id);
    if (!keys) return;
    try {
      window.localStorage.setItem(keys.messages, JSON.stringify(messages.slice(-60)));
      if (threadId) window.localStorage.setItem(keys.thread, threadId);
    } catch {
      // cuota o modo privado: la conversación sigue en memoria.
    }
  }, [hydrated, messages, threadId, user?.id]);

  useEffect(() => {
    if (!stickRef.current) return;
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages, sending, errorText, hydrated]);

  function syncStick() {
    const node = scrollRef.current;
    if (!node) return;
    const near = isNearBottom(node.scrollTop, node.scrollHeight, node.clientHeight);
    stickRef.current = near;
    setShowJump(!near);
  }

  function jumpToLatest() {
    stickRef.current = true;
    setShowJump(false);
    bottomRef.current?.scrollIntoView({ block: "end" });
  }

  const appendDirectAnswer = useCallback((promptId: CronosAnswerId, label: string) => {
    if (!hydratedRef.current) return;
    const now = Date.now();
    const fresh = buildCronosSnapshot(factsRef.current, new Date(now));
    const userMessage: CronosChatMessage = { id: `user-${now}`, role: "user", content: label, timestamp: now };
    const assistantMessage: CronosChatMessage = {
      id: `assistant-tracker-${now}`,
      role: "assistant",
      content: answerCronosPrompt(promptId, locale, fresh),
      timestamp: now + 1,
      source: "tracker",
    };
    stickRef.current = true;
    setShowJump(false);
    setErrorText(null);
    setInput("");
    setMessages((prev) => [...prev, userMessage, assistantMessage]);
  }, [locale]);

  const handleSend = useCallback(async (text: string, retry = false) => {
    const trimmed = text.trim();
    if (!trimmed || sending || !hydrated) return;
    const turn = interpretCronosQuestion(trimmed);
    if (turn && !retry) {
      const now = Date.now();
      const fresh = buildCronosSnapshot(factsRef.current, new Date(now));
      stickRef.current = true;
      setShowJump(false);
      setErrorText(null);
      setInput("");
      setMessages((prev) => [...prev, {
        id: `user-${now}`,
        role: "user",
        content: trimmed,
        timestamp: now,
      }, {
        id: `assistant-tracker-${now}`,
        role: "assistant",
        content: answerCronosTurn(turn, locale, fresh),
        timestamp: now + 1,
        source: "tracker",
      }]);
      return;
    }

    stickRef.current = true;
    setShowJump(false);
    setErrorText(null);
    setInput("");
    if (shouldAppendUserTurn(messages, trimmed, retry)) {
      setMessages((prev) => [...prev, { id: `user-${Date.now()}`, role: "user", content: trimmed, timestamp: Date.now() }]);
    }
    setSending(true);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    try {
      const result = await sendLaborChatMessage(trimmed, threadId || undefined, locale, undefined, controller.signal);
      if (!mountedRef.current) return;
      if (result.threadId) setThreadId(result.threadId);
      const offline = result.mode === "fallback";
      setMessages((prev) => [...prev, {
        id: `assistant-${Date.now()}`,
        role: "assistant",
        content: offline ? cronosOfflineNotice(locale) : result.response,
        timestamp: Date.now(),
        degraded: offline,
        source: "cronos",
      }]);
      if (offline) setErrorText(trimmed);
    } catch {
      if (!mountedRef.current) return;
      setMessages((prev) => [...prev, {
        id: `assistant-offline-${Date.now()}`,
        role: "assistant",
        content: cronosOfflineNotice(locale),
        timestamp: Date.now(),
        degraded: true,
        source: "cronos",
      }]);
      setErrorText(trimmed);
    } finally {
      window.clearTimeout(timeout);
      if (mountedRef.current) setSending(false);
    }
  }, [appendDirectAnswer, hydrated, locale, messages, prompts, sending, threadId]);

  function handleClear() {
    setMessages([]);
    setErrorText(null);
    setConfirmClear(false);
    setThreadId(createCronosThreadId());
    stickRef.current = true;
    setShowJump(false);
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void handleSend(input);
  }

  const timeLocale = locale === "en" ? "en-US" : "es-MX";

  return (
    <div data-testid="cronos-panel" style={{ display: "grid", gap: "16px" }}>
      <style>{`
        @keyframes cronosTyping {
          0%, 80%, 100% { opacity: 0.25; }
          40% { opacity: 1; }
        }
        .cronos-typing-dot { animation: cronosTyping 1.2s infinite; }
        .cronos-typing-dot:nth-child(2) { animation-delay: 0.15s; }
        .cronos-typing-dot:nth-child(3) { animation-delay: 0.3s; }
      `}</style>
      <div style={{ ...sectionCard, padding: "14px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
          <div style={avatarStyle("rgba(139,92,246,.14)", 34)}>
            <Bot size={17} color="var(--violet)" aria-hidden="true" />
          </div>
          <div style={{ minWidth: 0 }}>
            <h3 style={{ fontSize: "14px", fontWeight: 800, color: "var(--ink)", margin: 0 }}>{t("cronos.title")}</h3>
            <p style={{ fontSize: "12px", color: "var(--muted)", margin: "2px 0 0", lineHeight: 1.4 }}>{t("cronos.subtitle")}</p>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <span title={t("cronos.badgeTitle")} style={{ display: "inline-flex", alignItems: "center", gap: "5px", padding: "6px 10px", borderRadius: "999px", background: "rgba(16,185,129,.12)", color: "var(--ok)", fontSize: "11px", fontWeight: 800 }}>
            <Lock size={12} aria-hidden="true" /> {t("cronos.badge")}
          </span>
          {confirmClear ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "12px", color: "var(--ink)" }}>{t("cronos.clearConfirm")}</span>
              <button type="button" onClick={handleClear} style={textButton(true)}>{t("cronos.clearYes")}</button>
              <button type="button" onClick={() => setConfirmClear(false)} style={textButton(false)}>{t("cronos.clearNo")}</button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmClear(true)} style={textButton(false)} disabled={messages.length === 0}>
              <Trash2 size={13} aria-hidden="true" /> {t("cronos.clear")}
            </button>
          )}
        </div>
      </div>

      <p data-testid="cronos-read-only" style={{ margin: "-6px 2px 0", fontSize: "12px", lineHeight: 1.45, color: "var(--muted)" }}>
        {t("cronos.readOnly")}
      </p>

      <div style={{ ...sectionCard, padding: 0, display: "flex", flexDirection: "column", height: "min(460px, calc(100dvh - 300px))", minHeight: "340px", position: "relative" }}>
        <div
          ref={scrollRef}
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-busy={sending}
          onScroll={syncStick}
          style={{ flex: 1, overflowY: "auto", padding: "16px", display: "grid", gap: "14px", alignContent: "start" }}
        >
          {!hydrated && messages.length === 0 ? (
            <p data-testid="cronos-loading" style={{ margin: 0, color: "var(--muted)", fontSize: "13px" }}>{t("cronos.loading")}</p>
          ) : null}

          {hydrated && messages.length === 0 ? (
            <div data-testid="cronos-welcome" style={{ display: "grid", gap: "14px", alignContent: "start", padding: "8px 4px 4px" }}>
              <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                <div style={avatarStyle("rgba(139,92,246,.14)", 32)}>
                  <Bot size={15} color="var(--violet)" aria-hidden="true" />
                </div>
                <div style={{ display: "grid", gap: "4px" }}>
                  <strong style={{ color: "var(--ink)", fontSize: "15px" }}>{t("cronos.welcomeTitle")}</strong>
                  <p style={{ margin: 0, color: "var(--muted)", fontSize: "13px", lineHeight: 1.5, maxWidth: "42rem" }}>{t("cronos.welcomeBody")}</p>
                </div>
              </div>
              <div>
                <p style={{ margin: "0 0 8px", fontSize: "11px", fontWeight: 800, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--muted)" }}>{t("cronos.suggestions")}</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {prompts.map((prompt) => (
                    <button key={prompt.id} type="button" data-testid={`cronos-prompt-${prompt.id}`} disabled={!hydrated} onClick={() => appendDirectAnswer(prompt.id, prompt.label)} style={suggestionChip(true)}>
                      <Sparkles size={13} aria-hidden="true" /> {prompt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {messages.map((message) => (
            <article
              key={message.id}
              aria-label={message.role === "user" ? t("cronos.you") : t("cronos.assistant")}
              style={{ display: "flex", gap: "10px", flexDirection: message.role === "user" ? "row-reverse" : "row", alignItems: "flex-start" }}
            >
              <div style={avatarStyle(message.role === "user" ? "var(--brand-dim, rgba(59,130,246,.14))" : "rgba(139,92,246,.14)", 28)}>
                {message.role === "user"
                  ? <User size={13} color="var(--brand)" aria-hidden="true" />
                  : <Bot size={13} color="var(--violet)" aria-hidden="true" />}
              </div>
              <div style={{ maxWidth: "min(78%, 34rem)", display: "grid", gap: "4px" }}>
                <div
                  data-testid={message.role === "assistant" ? "labor-chat-assistant-message" : "labor-chat-user-message"}
                  style={{
                    padding: "10px 14px",
                    borderRadius: "14px",
                    background: message.role === "user" ? "var(--brand)" : "var(--bg)",
                    color: message.role === "user" ? "#fff" : "var(--ink)",
                    border: message.role === "assistant" ? "1px solid var(--border)" : "none",
                    fontSize: "15px",
                    lineHeight: 1.5,
                  }}
                >
                  <CronosBody content={message.content} tone={message.role} />
                  {message.source === "tracker" ? (
                    <div style={{ marginTop: "8px", fontSize: "11px", fontWeight: 700, color: message.role === "user" ? "rgba(255,255,255,.8)" : "var(--muted)" }}>{t("cronos.direct")}</div>
                  ) : null}
                  {message.degraded ? (
                    <div style={{ marginTop: "8px", fontSize: "11px", fontWeight: 700, color: "var(--warn)" }}>{t("cronos.degraded")}</div>
                  ) : null}
                </div>
                <time dateTime={new Date(message.timestamp).toISOString()} style={{ fontSize: "11px", color: "var(--muted)", textAlign: message.role === "user" ? "right" : "left" }}>
                  {new Date(message.timestamp).toLocaleTimeString(timeLocale, { hour: "2-digit", minute: "2-digit" })}
                </time>
              </div>
            </article>
          ))}

          {sending ? (
            <div role="status" data-testid="cronos-thinking" style={{ display: "flex", gap: "10px", alignItems: "center" }}>
              <div style={avatarStyle("rgba(139,92,246,.14)", 28)}>
                <Bot size={13} color="var(--violet)" aria-hidden="true" />
              </div>
              <div style={{ padding: "10px 14px", borderRadius: "14px", border: "1px solid var(--border)", background: "var(--bg)", fontSize: "14px", color: "var(--muted)", display: "inline-flex", alignItems: "center", gap: "8px" }}>
                <span>{t("cronos.thinking")}</span>
                <span aria-hidden="true" style={{ display: "inline-flex", gap: "3px" }}>
                  <span className="cronos-typing-dot">●</span>
                  <span className="cronos-typing-dot">●</span>
                  <span className="cronos-typing-dot">●</span>
                </span>
              </div>
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        {showJump ? (
          <button type="button" onClick={jumpToLatest} style={jumpButton()}>
            {t("cronos.jump")}
          </button>
        ) : null}

        {errorText ? (
          <div data-testid="cronos-error" role="alert" style={{ margin: "0 16px 8px", padding: "10px 12px", borderRadius: "10px", background: "rgba(239,68,68,.08)", border: "1px solid rgba(239,68,68,.28)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
            <p style={{ margin: 0, fontSize: "13px", lineHeight: 1.4, color: "var(--error)" }}>{t("cronos.error")}</p>
            <button type="button" data-testid="cronos-retry" onClick={() => void handleSend(errorText, true)} disabled={!hydrated || sending} style={retryButton()}>
              <RotateCcw size={14} aria-hidden="true" /> {t("cronos.retry")}
            </button>
          </div>
        ) : null}

          {hydrated && messages.length > 0 ? (
          <div style={{ padding: "0 16px 10px", display: "flex", gap: "8px", overflowX: "auto" }}>
            {prompts.map((prompt) => (
              <button key={prompt.id} type="button" data-testid={`cronos-prompt-${prompt.id}`} disabled={!hydrated} onClick={() => appendDirectAnswer(prompt.id, prompt.label)} style={suggestionChip(false)}>
                {prompt.label}
              </button>
            ))}
          </div>
        ) : null}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleSend(input);
          }}
          style={{ display: "flex", gap: "8px", alignItems: "flex-end", padding: "12px 16px calc(12px + env(safe-area-inset-bottom))", borderTop: "1px solid var(--border)" }}
        >
          <label htmlFor="cronos-input" style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>{t("cronos.placeholder")}</label>
          <textarea
            id="cronos-input"
            data-testid="labor-chat-input"
            value={input}
            rows={1}
            onChange={(event) => {
              setInput(event.target.value);
              const element = event.target;
              element.style.height = "auto";
              element.style.height = `${Math.min(element.scrollHeight, 120)}px`;
            }}
            onKeyDown={onInputKeyDown}
            placeholder={t("cronos.placeholder")}
            maxLength={2000}
            disabled={!hydrated || sending}
            style={{ ...fieldInput(), flex: 1, fontSize: "16px", lineHeight: 1.4, minHeight: "44px", maxHeight: "120px", resize: "none", padding: "10px 12px" }}
          />
          <button
            type="submit"
            data-testid="labor-chat-send"
            aria-label={t("cronos.send")}
            disabled={!hydrated || sending || !input.trim()}
            style={sendButton(sending || !input.trim())}
          >
            <Send size={16} aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}

function CronosBody({ content, tone }: { content: string; tone: "user" | "assistant" }) {
  const blocks = parseCronosMessage(content);
  return (
    <div style={{ display: "grid", gap: "8px" }}>
      {blocks.map((block, index) => <CronosBlockView key={index} block={block} tone={tone} />)}
    </div>
  );
}

function CronosBlockView({ block, tone }: { block: CronosBlock; tone: "user" | "assistant" }) {
  if (block.kind === "list") {
    return (
      <ul style={{ margin: 0, paddingLeft: "1.1rem", display: "grid", gap: "4px" }}>
        {block.items.map((item, index) => (
          <li key={index}><CronosInlines inlines={item} tone={tone} /></li>
        ))}
      </ul>
    );
  }
  return <p style={{ margin: 0 }}><CronosInlines inlines={block.inlines} tone={tone} /></p>;
}

function CronosInlines({ inlines, tone }: { inlines: CronosInline[]; tone: "user" | "assistant" }) {
  return (
    <>
      {inlines.map((inline, index) => {
        if (inline.kind === "time") {
          return <span key={index} style={timeStyle(tone)}>{inline.text}</span>;
        }
        if (inline.kind === "strong") return <strong key={index}>{inline.text}</strong>;
        return <span key={index}>{inline.text}</span>;
      })}
    </>
  );
}

function timeStyle(tone: "user" | "assistant"): CSSProperties {
  return {
    fontWeight: 800,
    fontVariantNumeric: "tabular-nums",
    color: tone === "user" ? "#fff" : "var(--ink)",
    background: tone === "user" ? "transparent" : "var(--brand-dim, rgba(59,130,246,.14))",
    borderRadius: "4px",
    padding: tone === "user" ? "0" : "0 4px",
  };
}

function avatarStyle(background: string, size: number): CSSProperties {
  return {
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: size > 30 ? "10px" : "999px",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background,
  };
}

function textButton(danger: boolean): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "5px",
    minHeight: "40px",
    padding: "0 12px",
    borderRadius: "8px",
    border: "1px solid var(--border)",
    background: danger ? "rgba(239,68,68,.1)" : "transparent",
    color: danger ? "var(--error)" : "var(--muted)",
    fontSize: "12px",
    fontWeight: 700,
    cursor: "pointer",
  };
}

function suggestionChip(roomy: boolean): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    minHeight: "44px",
    padding: roomy ? "8px 14px" : "8px 12px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: "var(--bg)",
    color: "var(--ink)",
    fontSize: "13px",
    fontWeight: 700,
    cursor: "pointer",
    flex: "0 0 auto",
    textAlign: "left",
  };
}

function sendButton(disabled: boolean): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "44px",
    height: "44px",
    flexShrink: 0,
    borderRadius: "10px",
    border: "none",
    background: "var(--brand)",
    color: "#fff",
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.55 : 1,
  };
}

function retryButton(): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "6px",
    minHeight: "44px",
    padding: "0 14px",
    borderRadius: "10px",
    border: "none",
    background: "var(--brand)",
    color: "#fff",
    fontSize: "13px",
    fontWeight: 700,
    cursor: "pointer",
  };
}

function jumpButton(): CSSProperties {
  return {
    position: "absolute",
    right: "16px",
    bottom: "84px",
    minHeight: "36px",
    padding: "0 12px",
    borderRadius: "999px",
    border: "1px solid var(--border)",
    background: "var(--surface)",
    color: "var(--ink)",
    fontSize: "12px",
    fontWeight: 700,
    cursor: "pointer",
    boxShadow: "0 6px 18px rgba(0,0,0,.12)",
  };
}
