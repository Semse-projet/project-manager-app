"use client";

import { useCallback, useEffect, useState } from "react";
import { Inbox, Mail, RotateCw, Send, Users, X } from "lucide-react";
import { useLanguage } from "../../../../lib/language-context";
import { invitationAcceptLink } from "../../../../lib/invitation-link";
import {
  cancelOrgInvitation,
  createOrgInvitation,
  fetchOrgInvitations,
  fetchOrganizations,
  resendOrgInvitation,
  SemseApiError,
  type OrgInvitationView
} from "../../../semse-api";
import {
  Banner,
  Button,
  Empty,
  List,
  ListRow,
  PageHeader,
  PageStack,
  Panel,
  Pill,
  SecretValue,
  touchInputStyle,
  type Notice,
  type Tone
} from "../../../../components/module-surface/ui";

const STATUS_TONE: Record<string, Tone> = { PENDING: "warn", ACCEPTED: "ok", CANCELED: "muted", EXPIRED: "muted" };

const COPY = {
  es: {
    title: "Equipo e invitaciones",
    intro: "Invita a un trabajador o a otro dueño por correo. Su acceso solo se crea cuando acepta con su propia cuenta.",
    email: "Correo de la persona",
    role: "Rol",
    roles: { WORKER: "Trabajador", CLIENT: "Dueño o administrador" } as Record<string, string>,
    roleHelp: {
      WORKER: "Registra sus horas y sus partes en las cuadrillas donde lo agreguen. No ve la auditoría ni invita.",
      CLIENT: "Administra la empresa: invita, gestiona cuadrillas, revisa partes y descarga la auditoría. Solo por correo; vence en 72 horas."
    } as Record<string, string>,
    jobTitle: "Puesto (opcional)",
    responsibilities: "Responsabilidades (opcional)",
    rolesNote: "Los permisos salen del rol; el puesto y las responsabilidades solo describen.",
    invite: "Invitar",
    none: "No hay invitaciones todavía.",
    cancel: "Cancelar",
    resend: "Reenviar",
    unavailable: "Las invitaciones aún no están habilitadas para tu empresa.",
    noOrg: "No hay una empresa asociada a tu cuenta.",
    link: "Enlace de invitación (se muestra una sola vez)",
    linkHelp: "Cópialo y envíalo a la persona si no recibe el correo.",
    newInvite: "Invitar a una persona",
    auditExport: "Descargar la auditoría de los últimos 30 días (CSV)",
    list: "Invitaciones",
    noneHint: "Cuando invites a alguien, verás aquí si aceptó.",
    status: { PENDING: "Pendiente", ACCEPTED: "Aceptada", CANCELED: "Cancelada", EXPIRED: "Vencida" } as Record<string, string>
  },
  en: {
    title: "Team and invitations",
    intro: "Invite a worker or another owner by email. Access is only created after they accept with their own account.",
    email: "Person's email",
    role: "Role",
    roles: { WORKER: "Worker", CLIENT: "Owner or administrator" } as Record<string, string>,
    roleHelp: {
      WORKER: "Logs hours and reports on the crews they are added to. Cannot see the audit log or invite.",
      CLIENT: "Runs the company: invites, manages crews, reviews reports and downloads the audit log. Email only; expires in 72 hours."
    } as Record<string, string>,
    jobTitle: "Job title (optional)",
    responsibilities: "Responsibilities (optional)",
    rolesNote: "Permissions come from the role; job title and responsibilities are descriptive only.",
    invite: "Invite",
    none: "No invitations yet.",
    cancel: "Cancel",
    resend: "Resend",
    unavailable: "Invitations are not enabled for your company yet.",
    noOrg: "No company is associated with your account.",
    link: "Invitation link (shown only once)",
    linkHelp: "Copy it and send it to the person if the email does not arrive.",
    newInvite: "Invite a person",
    auditExport: "Download the last 30 days of audit log (CSV)",
    list: "Invitations",
    noneHint: "When you invite someone, you will see here whether they accepted.",
    status: { PENDING: "Pending", ACCEPTED: "Accepted", CANCELED: "Canceled", EXPIRED: "Expired" } as Record<string, string>
  }
} as const;

export default function TeamInvitationsPage() {
  const { language } = useLanguage();
  const c = COPY[language];
  const [orgId, setOrgId] = useState<string | null>(null);
  const [rows, setRows] = useState<OrgInvitationView[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"WORKER" | "CLIENT">("WORKER");
  const [jobTitle, setJobTitle] = useState("");
  const [responsibilities, setResponsibilities] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);

  const inviteLink = (token: string) => invitationAcceptLink(window.location.origin, token);
  const describe = useCallback(
    (error: unknown) => (error instanceof SemseApiError && error.status === 404 ? c.unavailable : String((error as Error).message)),
    [c.unavailable]
  );

  const load = useCallback(
    async (id: string) => {
      try {
        setRows(await fetchOrgInvitations(id));
        setNotice(null);
      } catch (error) {
        setNotice({ tone: "error", text: describe(error) });
      }
    },
    [describe]
  );

  useEffect(() => {
    void (async () => {
      try {
        const orgs = await fetchOrganizations();
        const id = typeof orgs[0]?.id === "string" ? (orgs[0].id as string) : null;
        setOrgId(id);
        if (id) await load(id);
        else setNotice({ tone: "warn", text: c.noOrg });
      } catch (error) {
        setNotice({ tone: "error", text: describe(error) });
      }
    })();
  }, [load, describe, c.noOrg]);

  async function run(action: () => Promise<void>) {
    if (!orgId) return;
    setBusy(true);
    try {
      await action();
      await load(orgId);
    } catch (error) {
      setNotice({ tone: "error", text: describe(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageStack maxWidth={820}>
      <PageHeader icon={Users} title={c.title} description={c.intro} />
      {notice ? (
        <Banner tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.text}
        </Banner>
      ) : null}
      {orgId ? (
        <p style={{ margin: 0 }}>
          <a href={`/api/semse/organizations/${encodeURIComponent(orgId)}/audit/export`} download>
            {c.auditExport}
          </a>
        </p>
      ) : null}
      <Panel title={c.newInvite} icon={Mail}>
        <div style={{ display: "grid", gap: 14 }}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const created = await createOrgInvitation(orgId as string, {
                  email: email.trim(),
                  role,
                  ...(jobTitle.trim() ? { jobTitle: jobTitle.trim() } : {}),
                  ...(responsibilities.trim() ? { responsibilities: responsibilities.trim() } : {})
                });
                setLink(created.token ? inviteLink(created.token) : null);
                setEmail("");
                setJobTitle("");
                setResponsibilities("");
              });
            }}
            style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
          >
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={c.email}
              aria-label={c.email}
              style={{ ...touchInputStyle, flex: "1 1 240px", width: "auto" }}
            />
            <select
              value={role}
              onChange={(event) => setRole(event.target.value === "CLIENT" ? "CLIENT" : "WORKER")}
              aria-label={c.role}
              style={{ ...touchInputStyle, flex: "1 1 200px", width: "auto" }}
            >
              <option value="WORKER">{c.roles.WORKER}</option>
              <option value="CLIENT">{c.roles.CLIENT}</option>
            </select>
            <input
              type="text"
              maxLength={80}
              value={jobTitle}
              onChange={(event) => setJobTitle(event.target.value)}
              placeholder={c.jobTitle}
              aria-label={c.jobTitle}
              style={{ ...touchInputStyle, flex: "1 1 240px", width: "auto" }}
            />
            <textarea
              maxLength={500}
              rows={2}
              value={responsibilities}
              onChange={(event) => setResponsibilities(event.target.value)}
              placeholder={c.responsibilities}
              aria-label={c.responsibilities}
              style={{ ...touchInputStyle, flex: "1 1 100%", width: "auto" }}
            />
            <p style={{ flex: "1 1 100%", margin: 0, fontSize: 13, color: "var(--muted)" }}>
              {c.roleHelp[role]} {c.rolesNote}
            </p>
            <Button type="submit" variant="primary" size="touch" icon={Send} disabled={busy || !orgId}>
              {c.invite}
            </Button>
          </form>
          {link ? <SecretValue label={c.link} value={link} help={c.linkHelp} /> : null}
        </div>
      </Panel>
      <Panel title={c.list} icon={Users} padded={rows.length === 0}>
        {rows.length === 0 ? (
          <Empty icon={Inbox} title={c.none} description={c.noneHint} />
        ) : (
          <List>
            {rows.map((row, index) => (
              <ListRow key={row.invitationId} first={index === 0}>
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ flex: "1 1 200px", fontSize: 14, fontWeight: 600, color: "var(--ink)" }}>
                    {row.recipientMasked}
                    <span style={{ display: "block", fontSize: 12, fontWeight: 400, color: "var(--muted)" }}>
                      {c.roles[row.roleKey] ?? row.roleKey}
                      {row.jobTitle ? ` · ${row.jobTitle}` : ""}
                    </span>
                  </span>
                  <Pill tone={STATUS_TONE[row.status] ?? "muted"}>{c.status[row.status] ?? row.status}</Pill>
                  {row.status === "PENDING" ? (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <Button
                        size="touch"
                        icon={RotateCw}
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            const sent = await resendOrgInvitation(orgId as string, row.invitationId);
                            setLink(sent.token ? inviteLink(sent.token) : null);
                          })
                        }
                      >
                        {c.resend}
                      </Button>
                      <Button
                        variant="danger"
                        size="touch"
                        icon={X}
                        disabled={busy}
                        onClick={() => void run(async () => void (await cancelOrgInvitation(orgId as string, row.invitationId)))}
                      >
                        {c.cancel}
                      </Button>
                    </div>
                  ) : null}
                </div>
              </ListRow>
            ))}
          </List>
        )}
      </Panel>
    </PageStack>
  );
}
