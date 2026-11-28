"use client";

/**
 * SPEC-AUT-001 (bloque AUT-001-E) — Panel OMEGA de Permanent Loops.
 * Métricas por loop, presupuesto consumido, pause/resume y revisión humana
 * de propuestas (aceptar/rechazar alimenta la memoria de rechazos).
 */
import { useCallback, useEffect, useState } from "react";
import { Check, Pause, Play, Power, RefreshCw, Repeat, X } from "lucide-react";
import { AdminPageHeader } from "../../../../components/admin/AdminPageHeader";
import { Banner, Button, Empty, PageStack, Panel, Pill, toneFill } from "../../../../../components/module-surface/ui";

type LoopState = {
  paused: boolean;
  lastCycleAt: string | null;
  lastCycleStatus: string | null;
  cyclesCompleted: number;
  cyclesSkipped: number;
  findingsRecorded: number;
  proposalsOpened: number;
  tokensConsumed: number;
} | null;

type LoopView = {
  definition: {
    id: string;
    agentType: string;
    schedule: string;
    successMetric: string;
    budgetPerCycle: { maxTokens: number; maxProposals: number; timeoutMs: number };
    stopCriteria: { maxOpenProposals: number; cooldownDays: number; minConfidence: number };
  };
  state: LoopState;
  openProposals: number;
};

type LoopDecision = {
  id: string;
  target: string;
  kind: string;
  decision: string;
  outcome: string | null;
  rationale: string;
  confidence: number | null;
  createdAt: string;
};

function formatTimestamp(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function PermanentLoopsPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [loops, setLoops] = useState<LoopView[]>([]);
  const [decisions, setDecisions] = useState<Record<string, LoopDecision[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await fetch("/api/semse/ops/loops");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      setEnabled(Boolean(payload?.data?.enabled));
      setLoops(payload?.data?.loops ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadDecisions = useCallback(async (loopId: string) => {
    const res = await fetch(`/api/semse/ops/loops/${encodeURIComponent(loopId)}`);
    if (res.ok) {
      const payload = await res.json();
      setDecisions((prev) => ({ ...prev, [loopId]: payload?.data ?? [] }));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const togglePause = async (loop: LoopView) => {
    setBusy(loop.definition.id);
    try {
      await fetch(`/api/semse/ops/loops/${encodeURIComponent(loop.definition.id)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: loop.state?.paused ? "resume" : "pause" })
      });
      await load();
    } finally {
      setBusy(null);
    }
  };

  const resolveDecision = async (loopId: string, decisionId: string, outcome: "accepted" | "rejected") => {
    setBusy(decisionId);
    try {
      await fetch(`/api/semse/ops/loops/decisions/${encodeURIComponent(decisionId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ outcome })
      });
      await loadDecisions(loopId);
      await load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div style={{ padding: 24 }}>
      <PageStack maxWidth={960}>
        <AdminPageHeader
          title="Permanent Loops"
          subtitle="Agentes de fondo que detectan problemas y proponen — nunca mergean (ADR-021 P4)."
          icon={Repeat}
          iconColor="var(--signal)"
          iconBg={toneFill("signal", 14)}
          showBack={false}
          actions={
            <Button icon={RefreshCw} onClick={() => void load()}>Refrescar</Button>
          }
        />

        <Panel>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Power size={16} style={{ color: enabled ? "var(--ok)" : "var(--warn)" }} aria-hidden />
            <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)" }}>Kill switch global</span>
            {enabled === null ? (
              <Pill tone="muted">Consultando…</Pill>
            ) : enabled ? (
              <Pill tone="ok">ACTIVO</Pill>
            ) : (
              <Pill tone="warn">APAGADO</Pill>
            )}
            <span style={{ fontSize: 12, color: "var(--faint)", fontFamily: "var(--font-mono)" }}>
              AUTONOMY_LOOPS_ENABLED={enabled ? "true" : "false"}
            </span>
          </div>
        </Panel>

        {error ? <Banner tone="error">No se pudieron cargar los loops: {error}</Banner> : null}

        {!error && enabled !== null && loops.length === 0 ? (
          <Panel>
            <Empty icon={Repeat} title="Sin loops registrados" description="Cuando se registre un Permanent Loop aparecerá aquí con sus métricas y propuestas." />
          </Panel>
        ) : null}

        {loops.map((loop) => {
          const loopDecisions = decisions[loop.definition.id];
          const paused = Boolean(loop.state?.paused);
          return (
            <Panel
              key={loop.definition.id}
              title={<span style={{ fontFamily: "var(--font-mono)" }}>{loop.definition.id}</span>}
              icon={Repeat}
              actions={
                <>
                  <Pill tone="muted">cron {loop.definition.schedule}</Pill>
                  {paused ? <Pill tone="warn">PAUSADO</Pill> : <Pill tone="ok">EN MARCHA</Pill>}
                  <Button
                    icon={paused ? Play : Pause}
                    onClick={() => void togglePause(loop)}
                    busy={busy === loop.definition.id}
                  >
                    {paused ? "Reanudar" : "Pausar"}
                  </Button>
                </>
              }
            >
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
                <Metric label="Último ciclo" value={formatTimestamp(loop.state?.lastCycleAt)} hint={loop.state?.lastCycleStatus ?? undefined} />
                <Metric label="Ciclos ✓ / skip" value={`${loop.state?.cyclesCompleted ?? 0} / ${loop.state?.cyclesSkipped ?? 0}`} />
                <Metric label="Hallazgos" value={String(loop.state?.findingsRecorded ?? 0)} />
                <Metric
                  label="Propuestas abiertas"
                  value={`${loop.openProposals} / ${loop.definition.stopCriteria.maxOpenProposals}`}
                  tone={loop.openProposals >= loop.definition.stopCriteria.maxOpenProposals ? "warn" : undefined}
                />
                <Metric label="Tokens consumidos" value={`${loop.state?.tokensConsumed ?? 0}`} hint={`máx. ${loop.definition.budgetPerCycle.maxTokens} por ciclo`} />
                <Metric label="Métrica de éxito" value={loop.definition.successMetric} mono />
              </div>

              <div style={{ marginTop: 14 }}>
                {loopDecisions ? (
                  loopDecisions.length === 0 ? (
                    <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Sin hallazgos registrados.</p>
                  ) : (
                    <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
                      {loopDecisions.map((decision) => (
                        <li key={decision.id} style={{ fontSize: 13, border: "1px solid var(--border)", background: "var(--raised)", borderRadius: 10, padding: 12, color: "var(--ink)" }}>
                          <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                            <Pill tone="violet">{decision.kind}</Pill>
                            <span style={{ flex: "1 1 240px", minWidth: 0 }}>{decision.rationale}</span>
                            {decision.confidence !== null ? <span style={{ color: "var(--muted)", fontSize: 12 }}>conf {decision.confidence}</span> : null}
                            <span style={{ color: "var(--faint)", fontSize: 12 }}>{formatTimestamp(decision.createdAt)}</span>
                          </div>
                          {decision.decision === "proposed" && decision.outcome === "pending_review" ? (
                            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                              <Button
                                variant="primary"
                                icon={Check}
                                onClick={() => void resolveDecision(loop.definition.id, decision.id, "accepted")}
                                busy={busy === decision.id}
                              >
                                Aceptar
                              </Button>
                              <Button
                                variant="danger"
                                icon={X}
                                onClick={() => void resolveDecision(loop.definition.id, decision.id, "rejected")}
                                disabled={busy === decision.id}
                              >
                                Rechazar
                              </Button>
                            </div>
                          ) : (
                            <div style={{ marginTop: 6, fontSize: 12, color: "var(--muted)" }}>
                              {decision.decision}{decision.outcome ? ` → ${decision.outcome}` : ""}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )
                ) : (
                  <Button variant="ghost" onClick={() => void loadDecisions(loop.definition.id)}>
                    Ver hallazgos y propuestas →
                  </Button>
                )}
              </div>
            </Panel>
          );
        })}
      </PageStack>
    </div>
  );
}

function Metric({ label, value, hint, tone, mono }: { label: string; value: string; hint?: string; tone?: "warn"; mono?: boolean }) {
  return (
    <div style={{ background: "var(--raised)", border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px", minWidth: 0 }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".04em", textTransform: "uppercase", color: "var(--muted)" }}>{label}</div>
      <div
        style={{
          marginTop: 4,
          fontSize: mono ? 12 : 15,
          fontWeight: 800,
          color: tone ? `var(--${tone})` : "var(--ink)",
          fontFamily: mono ? "var(--font-mono)" : undefined,
          overflowWrap: "anywhere"
        }}
      >
        {value}
      </div>
      {hint ? <div style={{ marginTop: 2, fontSize: 11, color: "var(--faint)" }}>{hint}</div> : null}
    </div>
  );
}
