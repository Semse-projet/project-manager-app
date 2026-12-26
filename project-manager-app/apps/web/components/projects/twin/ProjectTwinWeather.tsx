"use client";

import { CloudRain, CloudSnow, Snowflake, Sun, Wind, CloudOff, type LucideIcon } from "lucide-react";
import type { TwinWeather } from "@/lib/project-twin/model";

const EVENT: Record<string, { label: string; Icon: LucideIcon }> = {
  RAIN: { label: "Lluvia", Icon: CloudRain },
  SNOW: { label: "Nieve", Icon: CloudSnow },
  WIND: { label: "Viento", Icon: Wind },
  FROST: { label: "Helada", Icon: Snowflake },
  HEAT: { label: "Calor", Icon: Sun },
};

const STATUS_LABEL: Record<TwinWeather["status"], string> = {
  ACTIVE: "Ahora",
  IMMINENT: "Próximas 24 h",
  FORECAST: "Pronóstico",
};

const SEVERITY_LABEL: Record<string, string> = { HIGH: "Alta", MODERATE: "Moderada", LOW: "Baja" };

function windowText(alert: TwinWeather): string {
  const fmt = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("es-MX", { weekday: "short", hour: "2-digit", minute: "2-digit" });
  };
  return `${fmt(alert.startTime)} – ${fmt(alert.endTime)}`;
}

/** Franja de clima de la obra (AC-PT-05, AC-PT-06). */
export default function ProjectTwinWeather({ weather }: { weather: TwinWeather[] | "unavailable" }) {
  if (weather === "unavailable") {
    return (
      <p style={{ display: "flex", alignItems: "center", gap: 8, margin: 0, fontSize: 13, color: "var(--muted)" }}>
        <CloudOff size={16} aria-hidden="true" /> Clima no disponible.
      </p>
    );
  }
  if (weather.length === 0) {
    return <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Sin alertas de clima para esta obra.</p>;
  }
  return (
    <section aria-label="Alertas de clima de la obra">
      <h3 style={{ margin: "0 0 8px", fontSize: 14, fontWeight: 800, color: "var(--ink)" }}>Clima en la obra</h3>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
        {weather.map((alert) => {
          const event = EVENT[alert.eventType] ?? { label: alert.eventType || "Clima", Icon: CloudRain };
          const urgent = alert.status === "ACTIVE" || alert.status === "IMMINENT";
          return (
            <li
              key={alert.id}
              style={{
                padding: 12, borderRadius: 12, background: "var(--bg)",
                border: `1px solid ${urgent ? "var(--warn)" : "var(--border)"}`,
                borderLeftWidth: urgent ? 4 : 1,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <event.Icon size={18} aria-hidden="true" style={{ color: urgent ? "var(--warn)" : "var(--info)" }} />
                <strong style={{ fontSize: 14, color: "var(--ink)" }}>{event.label}</strong>
                <span style={{ marginLeft: "auto", fontSize: 11, fontWeight: 700, color: urgent ? "var(--warn)" : "var(--muted)" }}>
                  {STATUS_LABEL[alert.status]}
                </span>
              </div>
              <p style={{ margin: "6px 0 0", fontSize: 12, color: "var(--muted)" }}>
                Severidad {SEVERITY_LABEL[alert.severity] ?? alert.severity} · {windowText(alert)}
              </p>
              {alert.affectedTrades.length > 0 && (
                <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--ink)" }}>Afecta: {alert.affectedTrades.join(", ")}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
