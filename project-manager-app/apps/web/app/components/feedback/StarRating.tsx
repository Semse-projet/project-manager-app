"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { Star } from "lucide-react";

export const RATING_LABELS = ["Muy malo", "Malo", "Regular", "Bueno", "Excelente"] as const;

const STAR_ON = "var(--warn)";
const STAR_OFF = "var(--border)";

/** Estrellas de solo lectura: se anuncian como "4 de 5 estrellas". */
export function StarRatingDisplay({ rating, size = 14 }: { rating: number; size?: number }) {
  const value = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span role="img" aria-label={`${value} de 5 estrellas`} style={{ display: "inline-flex", gap: 2 }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={size} aria-hidden="true" fill={i <= value ? STAR_ON : "none"} color={i <= value ? STAR_ON : STAR_OFF} />
      ))}
    </span>
  );
}

/**
 * Selector de calificación accesible: un grupo de radio con flechas del
 * teclado, para que se pueda calificar sin ratón y el lector de pantalla diga
 * qué significa cada estrella.
 */
export function StarRatingInput({
  value,
  onChange,
  size = 32,
  label = "Calificación",
  disabled = false,
}: {
  value: number;
  onChange: (value: number) => void;
  size?: number;
  label?: string;
  disabled?: boolean;
}) {
  const [hovered, setHovered] = useState(0);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const active = hovered || value;

  function select(n: number) {
    const next = Math.max(1, Math.min(5, n));
    onChange(next);
    refs.current[next - 1]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, n: number) {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      select(n + 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      select(n - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      select(1);
    } else if (event.key === "End") {
      event.preventDefault();
      select(5);
    }
  }

  return (
    <div>
      <div
        role="radiogroup"
        aria-label={label}
        style={{ display: "flex", gap: 6, justifyContent: "center", flexWrap: "wrap" }}
        onMouseLeave={() => setHovered(0)}
      >
        {[1, 2, 3, 4, 5].map((n) => {
          const checked = value === n;
          return (
            <button
              key={n}
              ref={(el) => {
                refs.current[n - 1] = el;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={`${n} de 5: ${RATING_LABELS[n - 1]}`}
              tabIndex={checked || (value === 0 && n === 1) ? 0 : -1}
              disabled={disabled}
              data-testid={`star-rating-${n}`}
              onMouseEnter={() => setHovered(n)}
              onClick={() => select(n)}
              onKeyDown={(event) => onKeyDown(event, n)}
              style={{
                minWidth: 44,
                minHeight: 44,
                display: "inline-grid",
                placeItems: "center",
                background: "none",
                border: "none",
                borderRadius: 10,
                cursor: disabled ? "not-allowed" : "pointer",
                padding: 4,
              }}
            >
              <Star size={size} aria-hidden="true" fill={active >= n ? STAR_ON : "none"} color={active >= n ? STAR_ON : STAR_OFF} />
            </button>
          );
        })}
      </div>
      <p aria-live="polite" style={{ textAlign: "center", fontSize: 13, fontWeight: 700, color: active ? "var(--ink)" : "var(--muted)", minHeight: 18, margin: "6px 0 0" }}>
        {active ? RATING_LABELS[active - 1] : "Elige de 1 a 5 estrellas"}
      </p>
    </div>
  );
}
