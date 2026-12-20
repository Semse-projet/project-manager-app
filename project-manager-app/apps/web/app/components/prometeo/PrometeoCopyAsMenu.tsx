"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Check, Copy } from "lucide-react";
import { canonicalPrometeoMessage, prometeoCopyText, type PrometeoCopyFormat } from "@semse/shared/prometeo-message";
import { useLanguage } from "../../../lib/language-context";
import { writePrometeoClipboard } from "./prometeo-clipboard";

const FORMATS: PrometeoCopyFormat[] = ["plain", "markdown", "whatsapp", "email"];

const FORMAT_KEYS: Record<PrometeoCopyFormat, string> = {
  plain: "prometeo.copy.plain",
  markdown: "prometeo.copy.markdown",
  whatsapp: "prometeo.copy.whatsapp",
  email: "prometeo.copy.email",
};

export const prometeoIconButtonStyle: CSSProperties = {
  width: 32,
  height: 32,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  border: "1px solid var(--border)",
  background: "var(--raised)",
  color: "var(--ink)",
  borderRadius: 8,
  cursor: "pointer",
  padding: 0,
  flexShrink: 0,
};

export function PrometeoCopyAsMenu({ text }: { text: string }) {
  const { t } = useLanguage();
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    itemRefs.current[0]?.focus();
    menuRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function copy(format: PrometeoCopyFormat) {
    const message = canonicalPrometeoMessage(text);
    const payload = prometeoCopyText(message, format);
    const write = format === "email"
      ? writePrometeoClipboard(message.plain, { html: message.emailHtml })
      : writePrometeoClipboard(payload);
    void write.then(() => {
      setCopied(true);
      setOpen(false);
      triggerRef.current?.focus();
    });
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const items = itemRefs.current.filter((item): item is HTMLButtonElement => item !== null);
    const index = items.findIndex((item) => item === document.activeElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  }

  const label = copied ? t("prometeo.copy.done") : t("prometeo.copy.as");

  return (
    <div ref={rootRef} style={{ display: "contents" }}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={label}
        title={label}
        onClick={() => setOpen((value) => !value)}
        style={{
          ...prometeoIconButtonStyle,
          width: "auto",
          padding: "0 10px",
          gap: 6,
          fontSize: 12,
          fontWeight: 700,
        }}
      >
        {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
        <span>{label}</span>
      </button>
      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={t("prometeo.copy.menu")}
          data-testid="prometeo-copy-menu"
          onKeyDown={onMenuKey}
          style={{
            flexBasis: "100%",
            order: 99,
            width: "100%",
            marginTop: 2,
            scrollMarginBottom: 16,
            padding: 4,
            borderRadius: 10,
            border: "1px solid var(--border)",
            background: "var(--surface)",
            display: "grid",
            gap: 2,
          }}
        >
          {FORMATS.map((format, index) => (
            <button
              key={format}
              ref={(node) => {
                itemRefs.current[index] = node;
              }}
              type="button"
              role="menuitem"
              onClick={() => copy(format)}
              style={{
                border: "none",
                background: "transparent",
                color: "var(--ink)",
                textAlign: "left",
                borderRadius: 8,
                padding: "7px 10px",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {t(FORMAT_KEYS[format])}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
