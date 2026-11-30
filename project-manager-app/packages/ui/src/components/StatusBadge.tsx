import type { HTMLAttributes } from "react";
import { cn } from "../lib/cn";

export type StatusBadgeVariant =
  | "success"
  | "warning"
  | "error"
  | "info"
  | "neutral"
  | "violet";

export interface StatusBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant: StatusBadgeVariant;
  text: string;
  size?: "sm" | "md";
  dot?: boolean;
}

const variantClassMap: Record<StatusBadgeVariant, string> = {
  success: "border-[color-mix(in_srgb,var(--ok,#10b981)_30%,transparent)] bg-[color-mix(in_srgb,var(--ok,#10b981)_12%,transparent)] text-[var(--ok,#10b981)]",
  warning: "border-[color-mix(in_srgb,var(--warn,#f59e0b)_30%,transparent)] bg-[color-mix(in_srgb,var(--warn,#f59e0b)_12%,transparent)] text-[var(--warn,#f59e0b)]",
  error: "border-[color-mix(in_srgb,var(--error,#ef4444)_30%,transparent)] bg-[color-mix(in_srgb,var(--error,#ef4444)_12%,transparent)] text-[var(--error,#ef4444)]",
  info: "border-[color-mix(in_srgb,var(--brand,#3b82f6)_30%,transparent)] bg-[color-mix(in_srgb,var(--brand,#3b82f6)_12%,transparent)] text-[var(--brand,#3b82f6)]",
  neutral: "border-[color-mix(in_srgb,var(--muted,#94a3b8)_30%,transparent)] bg-[color-mix(in_srgb,var(--muted,#94a3b8)_12%,transparent)] text-[var(--muted,#94a3b8)]",
  violet: "border-[color-mix(in_srgb,var(--violet,#8b5cf6)_30%,transparent)] bg-[color-mix(in_srgb,var(--violet,#8b5cf6)_12%,transparent)] text-[var(--violet,#8b5cf6)]",
};

const sizeClassMap = {
  sm: "px-2 py-0.5 text-[10px]",
  md: "px-2.5 py-1 text-[11px]",
} as const;

export function StatusBadge({
  variant,
  text,
  size = "md",
  dot = false,
  className,
  ...props
}: StatusBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border font-bold uppercase tracking-[0.08em] whitespace-nowrap",
        variantClassMap[variant],
        sizeClassMap[size],
        className
      )}
      {...props}
    >
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" /> : null}
      {text}
    </span>
  );
}
