"use client";

import { useRef, type KeyboardEvent } from "react";
import type { ProjectTwinModel } from "@/lib/project-twin/model";
import { STATE_MARK, STATE_TOKEN } from "./palette";

const WIDTH = 320;
const DEFAULT_LEVEL_H = 34;
const GAP = 4;
const BASE = 28;
const TITLE_MAX = 22;

function shortTitle(title: string): string {
  return title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1)}…` : title;
}

type Props = { model: ProjectTwinModel; selectedId: string | null; onSelect: (id: string | null) => void; nextId?: string | null; levelHeight?: number };

/** Corte vertical del edificio: un nivel por hito, de abajo hacia arriba (AC-PT-10). */
export default function ProjectTwin2D({ model, selectedId, onSelect, nextId = null, levelHeight }: Props) {
  const LEVEL_H = levelHeight ?? DEFAULT_LEVEL_H;
  const refs = useRef<Array<SVGGElement | null>>([]);
  const height = BASE + model.levels.length * (LEVEL_H + GAP) + 24;

  const onKey = (event: KeyboardEvent<SVGGElement>, index: number) => {
    let next: number;
    if (event.key === "ArrowUp") next = Math.min(model.levels.length - 1, index + 1);
    else if (event.key === "ArrowDown") next = Math.max(0, index - 1);
    else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(model.levels[index].id);
      return;
    } else return;
    event.preventDefault();
    refs.current[next]?.focus();
    onSelect(model.levels[next].id);
  };

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${height}`}
      role="group"
      aria-label="Edificio de la obra en 2D. Usa las flechas arriba y abajo para recorrer los niveles."
      style={{ display: "block", width: "100%", maxHeight: 520, padding: "12px 8px" }}
    >
      <defs>
        <pattern id="twin-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke="var(--bg)" strokeWidth="2" opacity="0.3" />
        </pattern>
        <pattern id="twin-dots" width="8" height="8" patternUnits="userSpaceOnUse">
          <circle cx="4" cy="4" r="1.2" fill="var(--bg)" opacity="0.35" />
        </pattern>
      </defs>
      <rect x="20" y={height - BASE + 6} width={WIDTH - 40} height="6" rx="3" fill="var(--border)" />
      {model.levels.map((level, index) => {
        const y = height - BASE - (index + 1) * (LEVEL_H + GAP);
        const selected = level.id === selectedId;
        const ghost = level.state === "pending" || level.state === "unknown";
        const pattern = level.state === "changes" ? "url(#twin-hatch)" : level.state === "review" ? "url(#twin-dots)" : null;
        return (
          <g
            key={level.id}
            ref={(el) => {
              refs.current[index] = el;
            }}
            role="button"
            tabIndex={selected || (selectedId === null && index === 0) ? 0 : -1}
            aria-pressed={selected}
            aria-label={`Nivel ${level.sequence}: ${level.title}, ${level.label}${level.id === nextId ? ", siguiente a construir" : ""}`}
            onClick={() => onSelect(level.id)}
            onKeyDown={(event) => onKey(event, index)}
            style={{ cursor: "pointer", outline: "none" }}
            className="project-twin-level"
          >
            <title>{`${level.title} — ${level.label}`}</title>
            <rect
              x="24" y={y} width={WIDTH - 48} height={LEVEL_H} rx="5"
              fill={STATE_TOKEN[level.state]}
              fillOpacity={ghost ? 0.18 : 0.9}
              stroke={selected ? "var(--ink)" : STATE_TOKEN[level.state]}
              strokeWidth={selected ? 3 : 1}
              strokeDasharray={ghost ? "5 4" : undefined}
            />
            {pattern && <rect x="24" y={y} width={WIDTH - 48} height={LEVEL_H} rx="5" fill={pattern} pointerEvents="none" />}
            <text x="34" y={y + LEVEL_H / 2 + 4} fontSize="12" fontWeight={700} fill={ghost ? "var(--ink)" : "var(--bg)"} pointerEvents="none">
              {`${STATE_MARK[level.state]} ${shortTitle(level.title)}`}
            </text>
            <text x={WIDTH - 34} y={y + LEVEL_H / 2 + 4} fontSize="10" textAnchor="end" fill={ghost ? "var(--muted)" : "var(--bg)"} pointerEvents="none">
              {level.id === nextId ? "→ Siguiente" : level.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
