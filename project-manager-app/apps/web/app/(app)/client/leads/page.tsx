"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  fetchLeads, fetchLeadStats, createLead, updateLead, deleteLead, chatWithPrometeo,
  type ContractorLead, type LeadStatus, type LeadStats, type Invoice,
} from "../../../semse-api";
import { EstimateModal } from "../../../../components/contractor/estimate-modal";
import { ErrorState } from "@semse/ui";
import { ActionErrorBanner, RetryButton } from "../../../components/feedback/ActionErrorBanner";
import { useLanguage, type LanguagePreference } from "../../../../lib/language-context";
import { Phone, Mail, MapPin, Plus, Search, RefreshCw, X, Briefcase, Clock, DollarSign, User, FileText, MessageSquare, Copy, Check, Pencil, Trash2 } from "lucide-react";

type T = (key: string) => string;

const STATUSES: LeadStatus[] = ["new", "contacted", "estimate_sent", "estimate_approved", "in_progress", "completed", "lost"];

const STATUS_COLORS: Record<LeadStatus, string> = {
  new: "var(--brand)",
  contacted: "var(--violet)",
  estimate_sent: "var(--warn)",
  estimate_approved: "var(--ok)",
  in_progress: "var(--accent)",
  completed: "var(--ok)",
  lost: "var(--error)",
};

/** Valores guardados en la base; se muestran tal cual porque son datos del contratista. */
const JOB_TYPES = ["Drywall", "Pintura", "Pisos", "Remodelación", "Reparación general", "Plomería", "Electricidad", "Limpieza post-obra", "Techo", "Otro"];
const URGENCIES = ["asap", "this_week", "this_month", "flexible"] as const;
const SOURCES = ["referral", "nextdoor", "facebook", "call", "website", "other"] as const;

const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

function statusLabel(status: LeadStatus, t: T) {
  return t(`leads.status.${status}`);
}

// Guarda la clave, no el texto traducido: así el mensaje sigue un cambio de idioma.
function errorKey(err: unknown, fallbackKey: string) {
  return err instanceof TypeError ? "mp.networkError" : fallbackKey;
}

function StatusBadge({ status, t }: { status: LeadStatus; t: T }) {
  const color = STATUS_COLORS[status] ?? "var(--muted)";
  return (
    <span style={{ fontSize: 11, fontWeight: 700, color, background: tint(color, 14), padding: "2px 8px", borderRadius: 20, whiteSpace: "nowrap" }}>
      {statusLabel(status, t)}
    </span>
  );
}

function StatKpi({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div style={{ textAlign: "center", padding: "12px 8px", background: "var(--surface)", border: `1px solid ${tint(color, 30)}`, borderRadius: 12 }}>
      <div style={{ fontSize: 22, fontWeight: 900, color }}>{value}</div>
      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2, fontWeight: 600 }}>{label}</div>
    </div>
  );
}

const EMPTY_FORM = {
  name: "", phone: "", email: "", address: "", city: "", state: "",
  jobType: "", description: "", budgetRange: "", urgency: "" as ContractorLead["urgency"] | "",
  notes: "", nextAction: "", nextActionAt: "", source: "" as ContractorLead["source"] | "",
  status: "new" as LeadStatus,
};

export default function LeadsPage() {
  const { t, language } = useLanguage();
  const [leads, setLeads] = useState<ContractorLead[]>([]);
  const [stats, setStats] = useState<LeadStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<LeadStatus | "">("");
  const [showForm, setShowForm] = useState(false);
  const [editingLead, setEditingLead] = useState<ContractorLead | null>(null);
  const [estimateLead, setEstimateLead] = useState<ContractorLead | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [nameTouched, setNameTouched] = useState(false);

  // La búsqueda espera a que el usuario deje de escribir: antes cada tecla pedía
  // dos endpoints al servidor.
  useEffect(() => {
    const id = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [l, s] = await Promise.all([
        fetchLeads({ search: search || undefined, status: filterStatus || undefined }),
        fetchLeadStats(),
      ]);
      setLeads(l);
      setStats(s);
      setLoaded(true);
    } catch {
      // Antes el error quedaba sin capturar y se veía "No hay leads todavía".
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [search, filterStatus]);

  useEffect(() => { void load(); }, [load]);

  function openNew() {
    setEditingLead(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setNameTouched(false);
    setShowForm(true);
  }

  function openEdit(lead: ContractorLead) {
    setEditingLead(lead);
    setFormError(null);
    setNameTouched(false);
    setForm({
      name: lead.name,
      phone: lead.phone ?? "",
      email: lead.email ?? "",
      address: lead.address ?? "",
      city: lead.city ?? "",
      state: lead.state ?? "",
      jobType: lead.jobType ?? "",
      description: lead.description ?? "",
      budgetRange: lead.budgetRange ?? "",
      urgency: lead.urgency ?? "",
      notes: lead.notes ?? "",
      nextAction: lead.nextAction ?? "",
      nextActionAt: lead.nextActionAt ? lead.nextActionAt.slice(0, 10) : "",
      source: lead.source ?? "",
      status: lead.status,
    });
    setShowForm(true);
  }

  async function handleSave() {
    setNameTouched(true);
    if (!form.name.trim() || saving) return;
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        name: form.name.trim(),
        phone: form.phone || null,
        email: form.email || null,
        address: form.address || null,
        city: form.city || null,
        state: form.state || null,
        jobType: form.jobType || null,
        description: form.description || null,
        budgetRange: form.budgetRange || null,
        urgency: form.urgency || null,
        notes: form.notes || null,
        nextAction: form.nextAction || null,
        nextActionAt: form.nextActionAt ? new Date(form.nextActionAt).toISOString() : null,
        source: form.source || null,
        status: form.status,
      };
      if (editingLead) {
        await updateLead(editingLead.id, payload);
      } else {
        await createLead(payload);
      }
      setShowForm(false);
      await load();
    } catch (err) {
      // El formulario queda abierto con lo escrito para poder reintentar.
      setFormError(errorKey(err, "leads.saveError"));
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(lead: ContractorLead, newStatus: LeadStatus) {
    setActionError(null);
    try {
      await updateLead(lead.id, { status: newStatus });
      await load();
    } catch (err) {
      setActionError(errorKey(err, "leads.actionError"));
    }
  }

  async function handleDelete(lead: ContractorLead) {
    setActionError(null);
    try {
      await deleteLead(lead.id);
      await load();
    } catch (err) {
      setActionError(errorKey(err, "leads.actionError"));
    }
  }

  const kpis = stats ? [
    { label: t("leads.kpi.total"), value: stats.total, color: "var(--muted)" },
    { label: t("leads.kpi.new"), value: stats.new, color: STATUS_COLORS.new },
    { label: t("leads.kpi.contacted"), value: stats.contacted, color: STATUS_COLORS.contacted },
    { label: t("leads.kpi.estimateSent"), value: stats.estimate_sent, color: STATUS_COLORS.estimate_sent },
    { label: t("leads.kpi.approved"), value: stats.estimate_approved, color: STATUS_COLORS.estimate_approved },
    { label: t("leads.kpi.inProgress"), value: stats.in_progress, color: STATUS_COLORS.in_progress },
    { label: t("leads.kpi.closed"), value: stats.completed, color: STATUS_COLORS.completed },
  ] : [];

  const filtering = Boolean(search || filterStatus);

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", display: "grid", gap: 16, paddingBottom: 24 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <h1 style={{ fontSize: 22, fontWeight: 900, color: "var(--ink)", margin: 0 }}>{t("leads.title")}</h1>
          <p style={{ fontSize: 13, color: "var(--muted)", margin: 0, marginTop: 2 }}>{t("leads.subtitle")}</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={() => void load()} disabled={loading} aria-busy={loading} aria-label={t("mp.refresh")}
            style={{ display: "inline-grid", placeItems: "center", width: 44, height: 44, borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--muted)", cursor: loading ? "default" : "pointer" }}>
            <RefreshCw size={15} aria-hidden="true" className={loading ? "animate-spin" : undefined} />
          </button>
          <button type="button" onClick={openNew} data-testid="lead-new"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "8px 16px", borderRadius: 10, border: "none", background: "var(--brand-fill)", color: "white", fontWeight: 700, fontSize: 14, cursor: "pointer" }}>
            <Plus size={15} aria-hidden="true" /> {t("leads.new")}
          </button>
        </div>
      </div>

      <ActionErrorBanner message={actionError ? t(actionError) : null} onDismiss={() => setActionError(null)} />

      {loadError ? (
        <ErrorState message={t("leads.loadError")} action={<RetryButton onRetry={() => void load()} label={t("mp.retry")} />} />
      ) : (
        <>
          {loaded && stats && (
            <div aria-label={t("leads.summary")} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 96px), 1fr))", gap: 8 }}>
              {kpis.map((k) => <StatKpi key={k.label} {...k} />)}
            </div>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <div style={{ position: "relative", flex: "1 1 220px", minWidth: 0 }}>
              <label htmlFor="leads-search" className="sr-only">{t("leads.searchLabel")}</label>
              <Search size={14} aria-hidden="true" style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
              <input
                id="leads-search"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t("leads.searchPlaceholder")}
                style={{ ...fieldStyle, paddingLeft: 34 }}
              />
            </div>
            <select
              aria-label={t("leads.filterLabel")}
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as LeadStatus | "")}
              style={{ ...fieldStyle, width: "auto", flex: "0 1 220px", cursor: "pointer" }}
            >
              <option value="">{t("leads.allStatuses")}</option>
              {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, t)}</option>)}
            </select>
          </div>

          {loading && !loaded && (
            <div role="status" style={{ padding: 24, borderRadius: 14, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--muted)", fontSize: 13 }}>
              {t("leads.loading")}
            </div>
          )}

          {loaded && leads.length === 0 && (
            <div data-testid="leads-empty" style={{ textAlign: "center", padding: "40px 20px", border: "1px dashed var(--border)", borderRadius: 14, display: "grid", gap: 8, justifyItems: "center" }}>
              <User size={36} aria-hidden="true" color="var(--muted)" />
              <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--ink)" }}>{t(filtering ? "leads.noMatches" : "leads.emptyTitle")}</p>
              <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>{t(filtering ? "leads.noMatchesBody" : "leads.emptyBody")}</p>
            </div>
          )}

          {loaded && leads.length > 0 && (
            <ul style={{ display: "grid", gap: 10, listStyle: "none", margin: 0, padding: 0 }}>
              {leads.map((lead) => (
                <LeadCard
                  key={lead.id}
                  lead={lead}
                  t={t}
                  language={language}
                  onEdit={() => openEdit(lead)}
                  onDelete={() => handleDelete(lead)}
                  onStatusChange={(s) => void handleStatusChange(lead, s)}
                  onEstimate={() => setEstimateLead(lead)}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {estimateLead && (
        <EstimateModal
          lead={estimateLead}
          onClose={() => setEstimateLead(null)}
          onCreated={(_invoice: Invoice) => {
            setEstimateLead(null);
            void load();
          }}
        />
      )}

      {showForm && (
        <LeadFormDialog
          t={t}
          editing={Boolean(editingLead)}
          form={form}
          setForm={setForm}
          saving={saving}
          error={formError ? t(formError) : null}
          nameTouched={nameTouched}
          onNameBlur={() => setNameTouched(true)}
          onDismissError={() => setFormError(null)}
          onClose={() => { if (!saving) setShowForm(false); }}
          onSave={() => void handleSave()}
        />
      )}
    </div>
  );
}

const fieldStyle: CSSProperties = {
  width: "100%",
  minHeight: 44,
  padding: "10px 12px",
  borderRadius: 10,
  border: "1px solid var(--border)",
  background: "var(--raised)",
  color: "var(--ink)",
  fontSize: 14,
  boxSizing: "border-box",
};

function LeadFormDialog({
  t, editing, form, setForm, saving, error, nameTouched, onNameBlur, onDismissError, onClose, onSave,
}: {
  t: T;
  editing: boolean;
  form: typeof EMPTY_FORM;
  setForm: (f: typeof EMPTY_FORM) => void;
  saving: boolean;
  error: string | null;
  nameTouched: boolean;
  onNameBlur: () => void;
  onDismissError: () => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const uid = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const nameMissing = nameTouched && !form.name.trim();

  useEffect(() => { nameRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = (patch: Partial<typeof EMPTY_FORM>) => setForm({ ...form, ...patch });
  const two: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))", gap: 10 };

  return (
    <div style={{ position: "fixed", inset: 0, background: "color-mix(in srgb, black 55%, transparent)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${uid}-title`}
        data-testid="lead-dialog"
        style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 20, width: "100%", maxWidth: 560, maxHeight: "90vh", overflowY: "auto" }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <h2 id={`${uid}-title`} style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "var(--ink)" }}>
            {editing ? t("leads.editTitle") : t("leads.new")}
          </h2>
          <button type="button" onClick={onClose} aria-label={t("leads.close")}
            style={{ display: "inline-grid", placeItems: "center", width: 44, height: 44, border: "none", borderRadius: 10, background: "transparent", color: "var(--muted)", cursor: "pointer" }}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form noValidate onSubmit={(e) => { e.preventDefault(); onSave(); }} style={{ display: "grid", gap: 12 }}>
          <ActionErrorBanner message={error} onDismiss={onDismissError} />

          <Field label={`${t("leads.field.name")} *`}>
            <input ref={nameRef} data-testid="lead-name" value={form.name} onBlur={onNameBlur} onChange={(e) => set({ name: e.target.value })}
              placeholder="Juan Rodríguez" autoComplete="name" required aria-invalid={nameMissing}
              aria-describedby={nameMissing ? `${uid}-name-error` : undefined} style={fieldStyle} />
            {nameMissing && (
              <span id={`${uid}-name-error`} role="alert" data-testid="lead-name-error" style={{ display: "block", marginTop: 4, fontSize: 12, color: "var(--error)", textTransform: "none", letterSpacing: 0, fontWeight: 600 }}>
                {t("leads.nameRequired")}
              </span>
            )}
          </Field>

          <div style={two}>
            <Field label={t("leads.field.phone")}>
              <input type="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="(305) 555-0100" autoComplete="tel" style={fieldStyle} />
            </Field>
            <Field label={t("leads.field.email")}>
              <input type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} placeholder="juan@email.com" autoComplete="email" style={fieldStyle} />
            </Field>
          </div>

          <Field label={t("leads.field.address")}>
            <input value={form.address} onChange={(e) => set({ address: e.target.value })} placeholder="123 Main St" autoComplete="street-address" style={fieldStyle} />
          </Field>

          <div style={two}>
            <Field label={t("leads.field.city")}>
              <input value={form.city} onChange={(e) => set({ city: e.target.value })} placeholder="Miami" autoComplete="address-level2" style={fieldStyle} />
            </Field>
            <Field label={t("leads.field.state")}>
              <input value={form.state} onChange={(e) => set({ state: e.target.value })} placeholder="FL" autoComplete="address-level1" style={fieldStyle} />
            </Field>
          </div>

          <div style={two}>
            <Field label={t("leads.field.jobType")}>
              <select value={form.jobType} onChange={(e) => set({ jobType: e.target.value })} style={fieldStyle}>
                <option value="">{t("leads.choose")}</option>
                {JOB_TYPES.map((j) => <option key={j} value={j}>{j}</option>)}
              </select>
            </Field>
            <Field label={t("leads.field.budget")}>
              <input value={form.budgetRange} onChange={(e) => set({ budgetRange: e.target.value })} placeholder="$500 - $1,500" style={fieldStyle} />
            </Field>
          </div>

          <Field label={t("leads.field.description")}>
            <textarea value={form.description} onChange={(e) => set({ description: e.target.value })} placeholder={t("leads.descriptionPlaceholder")} rows={2} style={{ ...fieldStyle, resize: "vertical" }} />
          </Field>

          <div style={two}>
            <Field label={t("leads.field.urgency")}>
              <select value={form.urgency ?? ""} onChange={(e) => set({ urgency: e.target.value as ContractorLead["urgency"] })} style={fieldStyle}>
                <option value="">{t("leads.choose")}</option>
                {URGENCIES.map((u) => <option key={u} value={u}>{t(`leads.urgency.${u}`)}</option>)}
              </select>
            </Field>
            <Field label={t("leads.field.source")}>
              <select value={form.source ?? ""} onChange={(e) => set({ source: e.target.value as ContractorLead["source"] })} style={fieldStyle}>
                <option value="">{t("leads.choose")}</option>
                {SOURCES.map((s) => <option key={s} value={s}>{t(`leads.source.${s}`)}</option>)}
              </select>
            </Field>
          </div>

          <div style={two}>
            <Field label={t("leads.field.status")}>
              <select value={form.status} onChange={(e) => set({ status: e.target.value as LeadStatus })} style={fieldStyle}>
                {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, t)}</option>)}
              </select>
            </Field>
            <Field label={t("leads.field.nextActionAt")}>
              <input type="date" value={form.nextActionAt} onChange={(e) => set({ nextActionAt: e.target.value })} style={fieldStyle} />
            </Field>
          </div>

          <Field label={t("leads.field.nextAction")}>
            <input value={form.nextAction} onChange={(e) => set({ nextAction: e.target.value })} placeholder={t("leads.nextActionPlaceholder")} style={fieldStyle} />
          </Field>

          <Field label={t("leads.field.notes")}>
            <textarea value={form.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} style={{ ...fieldStyle, resize: "vertical" }} />
          </Field>

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap", marginTop: 6 }}>
            <button type="button" onClick={onClose} disabled={saving}
              style={{ minHeight: 44, padding: "8px 16px", borderRadius: 10, border: "1px solid var(--border)", background: "transparent", color: "var(--muted)", cursor: "pointer", fontSize: 14 }}>
              {t("leads.cancel")}
            </button>
            <button type="submit" data-testid="lead-save" disabled={saving} aria-busy={saving}
              style={{ minHeight: 44, padding: "8px 20px", borderRadius: 10, border: "none", background: "var(--brand-fill)", color: "white", fontWeight: 700, fontSize: 14, cursor: saving ? "default" : "pointer", opacity: saving ? 0.7 : 1 }}>
              {saving ? t("leads.saving") : editing ? t("leads.saveChanges") : t("leads.create")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function LeadCard({
  lead, t, language, onEdit, onDelete, onStatusChange, onEstimate,
}: {
  lead: ContractorLead;
  t: T;
  language: LanguagePreference;
  onEdit: () => void;
  onDelete: () => Promise<void>;
  onStatusChange: (s: LeadStatus) => void;
  onEstimate: () => void;
}) {
  const uid = useId();
  const [generatingMsg, setGeneratingMsg] = useState(false);
  // El mensaje se guarda con los datos que lo generaron; si el lead cambia
  // (nombre, trabajo, estado o idioma), deja de mostrarse para no copiar un texto viejo.
  const msgInputs = [lead.name, lead.jobType ?? "", lead.description ?? "", lead.status, language].join("\u0000");
  const [generated, setGenerated] = useState<{ text: string; inputs: string } | null>(null);
  const generatedMsg = generated && generated.inputs === msgInputs ? generated.text : null;
  const [msgError, setMsgError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function handleGenerateMessage() {
    setGeneratingMsg(true);
    setGenerated(null);
    setMsgError(false);
    const inputs = msgInputs;
    try {
      const job = lead.jobType ?? lead.description ?? (language === "en" ? "a construction job" : "trabajo de construcción");
      const prompt = language === "en"
        ? `Write a professional WhatsApp message in English for the client ${lead.name}. The job is: ${job}. The lead status is: ${statusLabel(lead.status, t)}. Include a greeting, the subject and a clear next step. At most 3 short paragraphs. Only the message text, no extra explanation.`
        : `Redacta un mensaje de WhatsApp profesional en español para el cliente ${lead.name}. El trabajo es: ${job}. El estado del lead es: ${statusLabel(lead.status, t)}. Incluye un saludo, el asunto del mensaje y un próximo paso claro. Máximo 3 párrafos cortos. Solo el texto del mensaje, sin explicaciones adicionales.`;
      const res = await chatWithPrometeo({ message: prompt, agentId: "assistant" });
      if (!res.response) throw new Error("empty");
      setGenerated({ text: res.response, inputs });
    } catch {
      // Antes el aviso de error se mostraba como si fuera el mensaje generado, con botón Copiar.
      setMsgError(true);
    } finally {
      setGeneratingMsg(false);
    }
  }

  function handleCopy(text: string) {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => undefined);
  }

  async function confirmDelete() {
    setDeleting(true);
    try { await onDelete(); } finally { setDeleting(false); setConfirmingDelete(false); }
  }

  const locale = language === "en" ? "en-US" : "es-MX";
  const actionBtn = (color: string): CSSProperties => ({
    display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "8px 12px", borderRadius: 10,
    border: `1px solid ${tint(color, 30)}`, background: tint(color, 10), color, cursor: "pointer", fontSize: 13, fontWeight: 700,
  });

  return (
    <li data-testid={`lead-${lead.id}`} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: "14px 16px", display: "grid", gap: 12 }}>
      <div style={{ display: "grid", gap: 6, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "var(--ink)", overflowWrap: "anywhere" }}>{lead.name}</h2>
          <StatusBadge status={lead.status} t={t} />
          {lead.urgency && (
            <span style={{ fontSize: 11, color: "var(--muted)", background: "var(--raised)", padding: "2px 8px", borderRadius: 10, border: "1px solid var(--border)" }}>
              {t(`leads.urgency.${lead.urgency}`)}
            </span>
          )}
        </div>

        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 13, color: "var(--muted)" }}>
          {lead.phone && (
            <a href={`tel:${lead.phone}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "inherit" }}>
              <Phone size={12} aria-hidden="true" /> {lead.phone}
            </a>
          )}
          {lead.email && (
            <a href={`mailto:${lead.email}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "inherit", overflowWrap: "anywhere" }}>
              <Mail size={12} aria-hidden="true" /> {lead.email}
            </a>
          )}
          {(lead.city ?? lead.address) && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <MapPin size={12} aria-hidden="true" /> {[lead.city, lead.state].filter(Boolean).join(", ") || lead.address}
            </span>
          )}
        </div>

        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 13 }}>
          {lead.jobType && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--violet)" }}>
              <Briefcase size={12} aria-hidden="true" /> {lead.jobType}
            </span>
          )}
          {lead.budgetRange && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--ok)" }}>
              <DollarSign size={12} aria-hidden="true" /> {lead.budgetRange}
            </span>
          )}
          {lead.nextAction && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--muted)" }}>
              <Clock size={12} aria-hidden="true" /> {lead.nextAction}
              {lead.nextActionAt && ` · ${new Date(lead.nextActionAt).toLocaleDateString(locale)}`}
            </span>
          )}
        </div>

        {lead.description && (
          <p style={{ margin: 0, fontSize: 13, color: "var(--muted)", lineHeight: 1.45 }}>{lead.description}</p>
        )}
      </div>

      {msgError && (
        <div role="alert" data-testid={`lead-msg-error-${lead.id}`} style={{ fontSize: 13, color: "var(--error)", fontWeight: 600 }}>
          {t("leads.messageError")}
        </div>
      )}

      {generatedMsg && (
        <div style={{ padding: "10px 12px", background: tint("var(--ok)", 8), border: `1px solid ${tint("var(--ok)", 25)}`, borderRadius: 10, display: "grid", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "var(--ok)", textTransform: "uppercase" }}>{t("leads.generatedTitle")}</span>
            <button type="button" onClick={() => handleCopy(generatedMsg)} aria-live="polite"
              style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, padding: "6px 12px", borderRadius: 8, border: `1px solid ${tint("var(--ok)", 35)}`, background: copied ? "var(--ok)" : "transparent", color: copied ? "white" : "var(--ok)", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
              {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              {copied ? t("leads.copied") : t("leads.copy")}
            </button>
          </div>
          <div style={{ fontSize: 13, color: "var(--ink)", whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{generatedMsg}</div>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label htmlFor={`${uid}-status`} className="sr-only">{t("leads.changeStatusOf")} {lead.name}</label>
        <select
          id={`${uid}-status`}
          data-testid={`lead-status-${lead.id}`}
          value={lead.status}
          onChange={(e) => onStatusChange(e.target.value as LeadStatus)}
          style={{ ...fieldStyle, width: "auto", fontSize: 13, cursor: "pointer" }}
        >
          {STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, t)}</option>)}
        </select>
        <button type="button" onClick={onEstimate} style={actionBtn("var(--brand)")}>
          <FileText size={13} aria-hidden="true" /> {t("leads.estimate")}
        </button>
        <button type="button" onClick={() => void handleGenerateMessage()} disabled={generatingMsg} aria-busy={generatingMsg} style={{ ...actionBtn("var(--ok)"), opacity: generatingMsg ? 0.7 : 1 }}>
          <MessageSquare size={13} aria-hidden="true" /> {generatingMsg ? t("leads.generating") : t("leads.message")}
        </button>
        <button type="button" onClick={onEdit} style={actionBtn("var(--muted)")}>
          <Pencil size={13} aria-hidden="true" /> {t("leads.edit")}
        </button>
        {confirmingDelete ? (
          <span role="group" aria-label={t("leads.confirmDelete")} style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 13, color: "var(--ink)", fontWeight: 600 }}>{t("leads.confirmDelete")}</span>
            <button type="button" data-testid={`lead-delete-confirm-${lead.id}`} onClick={() => void confirmDelete()} disabled={deleting}
              style={{ ...actionBtn("var(--error)"), background: "color-mix(in srgb, var(--error) 80%, black)", color: "white" }}>
              {deleting ? t("leads.deleting") : t("leads.yesDelete")}
            </button>
            <button type="button" onClick={() => setConfirmingDelete(false)} disabled={deleting} style={actionBtn("var(--muted)")}>
              {t("leads.cancel")}
            </button>
          </span>
        ) : (
          <button type="button" data-testid={`lead-delete-${lead.id}`} onClick={() => setConfirmingDelete(true)} aria-label={`${t("leads.delete")} ${lead.name}`} style={actionBtn("var(--error)")}>
            <Trash2 size={13} aria-hidden="true" /> {t("leads.delete")}
          </button>
        )}
      </div>
    </li>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  // La etiqueta envuelve el control: así queda asociada sin depender de ids.
  return (
    <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "var(--muted)" }}>
      <span style={{ display: "block", marginBottom: 4 }}>{label}</span>
      {children}
    </label>
  );
}
