import type { ElementType } from "react";
import { cn } from "../lib/cn";
import { HtmlInCanvasPanel } from "./HtmlInCanvasPanel";

type IconType = ElementType;

export type StatCardColor = "blue" | "green" | "amber" | "red" | "violet" | "cyan" | "orange";

export interface StatCardProps {
  label: string;
  value: string | number;
  delta?: {
    value: number;
    label?: string;
    inverted?: boolean;
  };
  icon?: IconType;
  color?: StatCardColor;
  description?: string;
  loading?: boolean;
  className?: string;
}

const colorMap: Record<StatCardColor, string> = {
  blue: "border-[color-mix(in_srgb,var(--brand,#3b82f6)_30%,transparent)] bg-[color-mix(in_srgb,var(--brand,#3b82f6)_12%,transparent)] text-[var(--brand,#3b82f6)]",
  green: "border-[color-mix(in_srgb,var(--ok,#10b981)_30%,transparent)] bg-[color-mix(in_srgb,var(--ok,#10b981)_12%,transparent)] text-[var(--ok,#10b981)]",
  amber: "border-[color-mix(in_srgb,var(--warn,#f59e0b)_30%,transparent)] bg-[color-mix(in_srgb,var(--warn,#f59e0b)_12%,transparent)] text-[var(--warn,#f59e0b)]",
  red: "border-[color-mix(in_srgb,var(--error,#ef4444)_30%,transparent)] bg-[color-mix(in_srgb,var(--error,#ef4444)_12%,transparent)] text-[var(--error,#ef4444)]",
  violet: "border-[color-mix(in_srgb,var(--violet,#8b5cf6)_30%,transparent)] bg-[color-mix(in_srgb,var(--violet,#8b5cf6)_12%,transparent)] text-[var(--violet,#8b5cf6)]",
  cyan: "border-[color-mix(in_srgb,var(--signal,#06b6d4)_30%,transparent)] bg-[color-mix(in_srgb,var(--signal,#06b6d4)_12%,transparent)] text-[var(--signal,#06b6d4)]",
  orange: "border-[color-mix(in_srgb,var(--accent,#ff6a00)_30%,transparent)] bg-[color-mix(in_srgb,var(--accent,#ff6a00)_12%,transparent)] text-[var(--accent,#ff6a00)]",
};

export function StatCard({
  label,
  value,
  delta,
  icon: Icon,
  color = "blue",
  description,
  loading = false,
  className,
}: StatCardProps) {
  const isPositiveDelta = delta ? (delta.inverted ? delta.value < 0 : delta.value > 0) : null;
  const deltaClass =
    isPositiveDelta === null ? "text-[var(--muted,#94a3b8)]" : isPositiveDelta ? "text-[var(--ok,#6ee7b7)]" : "text-[var(--error,#fca5a5)]";

  if (loading) {
    return (
      <div className={cn("rounded-2xl border border-[var(--border,rgba(255,255,255,.1))] bg-[var(--surface,#0d1220)] p-5", className)}>
        <div className="mb-3 h-3 w-24 animate-pulse rounded bg-[var(--overlay,rgba(255,255,255,.1))]" />
        <div className="h-8 w-16 animate-pulse rounded bg-[var(--overlay,rgba(255,255,255,.1))]" />
      </div>
    );
  }

  return (
    <HtmlInCanvasPanel
      as="section"
      className={cn("relative overflow-hidden rounded-2xl border border-[var(--border,rgba(255,255,255,.1))] bg-[var(--surface,#0d1220)] p-5", className)}
      canvasClassName="rounded-2xl"
      minHeight={148}
    >
      <div className="absolute inset-x-0 top-0 h-0.5 bg-[var(--line,rgba(255,255,255,.1))]" />
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--muted,#94a3b8)]">{label}</p>
        </div>
        {Icon ? (
          <div className={cn("flex h-9 w-9 items-center justify-center rounded-xl border", colorMap[color])}>
            <Icon className="h-4 w-4" />
          </div>
        ) : null}
      </div>

      <div className="space-y-1">
        <p className="text-3xl font-extrabold tracking-[-0.03em] text-[var(--ink,#fff)]">{value}</p>
        {description ? <p className="text-xs text-[var(--muted,#94a3b8)]">{description}</p> : null}
      </div>

      {delta ? (
        <div className={cn("mt-4 flex items-center gap-1.5 text-xs font-semibold", deltaClass)}>
          <span>{delta.value > 0 ? "+" : ""}{delta.value}%</span>
          {delta.label ? <span className="font-normal text-[var(--muted,#94a3b8)]">{delta.label}</span> : null}
        </div>
      ) : null}
    </HtmlInCanvasPanel>
  );
}
