import crypto from "node:crypto";
import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException
} from "@nestjs/common";
import { hasPermission } from "../../common/rbac.js";
import { hashPassword } from "../../common/auth-password.js";
import { AuditService } from "../../infrastructure/audit/audit.service.js";
import { EmailService } from "../../infrastructure/email/email.service.js";
import { SemseLoggerService } from "../../infrastructure/observability/semse-logger.service.js";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";
import { AuthService } from "../auth/auth.service.js";

/**
 * BO-01 — invitaciones personales a una organización.
 * Spec: docs/specs/core/org-invitations.spec.md
 */

/** Escapa texto que proviene de datos (p. ej. el nombre de la empresa) antes de meterlo en HTML. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Una sola línea: evita saltos de línea de datos en el asunto o el texto del correo. */
function singleLine(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").trim();
}

/** T-08 (core.org-invitations-roles, APPROVED): WORKER y CLIENT; PRO/OPS_ADMIN no son invitables. */
export const INVITABLE_ROLES = ["WORKER", "CLIENT"] as const;
const DEFAULT_EXPIRY_DAYS = 7;
/** R-02: una invitación de dueño (CLIENT) caduca como máximo a las 72 h y solo viaja por correo. */
export const CLIENT_INVITATION_MAX_HOURS = 72;

/** R-01: solo un CLIENT con Membership ACTIVE en esa org puede invitar a otro CLIENT. */
export function canInviteRole(actorRolesInOrg: readonly string[], role: string): boolean {
  if (!(INVITABLE_ROLES as readonly string[]).includes(role)) return false;
  return role === "CLIENT" ? actorRolesInOrg.includes("CLIENT") : true;
}

/** Caducidad efectiva: 72 h para CLIENT (recorte, AC-05); días pedidos o 7 para WORKER. */
export function invitationExpiry(role: string, expiresInDays: number | undefined, now = Date.now()): Date {
  const requested = now + (expiresInDays ?? DEFAULT_EXPIRY_DAYS) * 24 * 60 * 60 * 1000;
  if (role !== "CLIENT") return new Date(requested);
  return new Date(Math.min(requested, now + CLIENT_INVITATION_MAX_HOURS * 60 * 60 * 1000));
}

const ROLE_LABEL_ES: Record<string, string> = { WORKER: "trabajador", CLIENT: "dueño o administrador" };

export type InvitationActor = {
  tenantId: string;
  orgId: string;
  userId: string;
  roles: string[];
};

export type InvitationSummary = {
  invitationId: string;
  status: string;
  roleKey: string;
  jobTitle: string | null;
  responsibilities: string | null;
  recipientMasked: string;
  expiresAt: Date;
  lastSentAt: Date | null;
  createdAt: Date;
};

export function isOrgInvitationsEnabled(): boolean {
  return process.env.SEMSE_ORG_INVITATIONS_ENABLED === "true";
}

/** BO-03: el token viaja solo por correo al destinatario; no se devuelve a quien invita. */
export function isInvitationEmailDeliveryEnabled(): boolean {
  return process.env.SEMSE_INVITATION_EMAIL_DELIVERY === "true";
}

/** BO-03: registro de cuentas nuevas con invitación. Exige también entrega por correo. */
export function isInvitedRegistrationEnabled(): boolean {
  return isOrgInvitationsEnabled() && isInvitationEmailDeliveryEnabled() && process.env.SEMSE_INVITED_REGISTRATION_ENABLED === "true";
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  const visible = local.slice(0, 1);
  return `${visible}${"*".repeat(Math.max(local.length - 1, 2))}@${domain}`;
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// Audit M6 / SEC-05: invitation contact hashes use a dedicated HMAC key with no
// fallback of any kind (no literal, no reuse of AUTH_SECRET). Without it every
// invitation operation is refused (fail closed) and, in production with
// invitations on, the API refuses to boot (validateApiEnv in @semse/shared).
export const INVITATION_HASH_KEY_ENV = "SEMSE_INVITATION_HASH_KEY";
export const INVITATION_HASH_KEY_MIN_LENGTH = 32;

export function invitationHashKey(env: NodeJS.ProcessEnv = process.env): string {
  const key = env[INVITATION_HASH_KEY_ENV]?.trim();
  if (!key || key.length < INVITATION_HASH_KEY_MIN_LENGTH) {
    throw new Error(`${INVITATION_HASH_KEY_ENV} must be set (at least ${INVITATION_HASH_KEY_MIN_LENGTH} characters)`);
  }
  return key;
}

export function invitationSecureConfigReady(env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    invitationHashKey(env);
    return true;
  } catch {
    return false;
  }
}

function assertInvitationSecureConfig(): void {
  if (!invitationSecureConfigReady()) {
    // Never echo the key or its length; only say the feature is unavailable.
    throw new ServiceUnavailableException("Invitaciones no disponibles: falta configuración segura");
  }
}

function hashContact(email: string): string {
  return crypto.createHmac("sha256", invitationHashKey()).update(email).digest("hex");
}

function newToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

type SummaryRow = {
  id: string;
  status: string;
  roleKey: string;
  jobTitle?: string | null;
  responsibilities?: string | null;
  contactEmail: string;
  expiresAt: Date;
  lastSentAt: Date | null;
  createdAt: Date;
};

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    private readonly auth: AuthService,
    private readonly logger: SemseLoggerService
  ) {}

  private assertEnabled(): void {
    if (!isOrgInvitationsEnabled()) {
      throw new NotFoundException();
    }
    assertInvitationSecureConfig();
  }

  /** Roles efectivos del actor en la Org objetivo (ACTIVE, mismo tenant) o 404/403. */
  private async requireOrgPermission(actor: InvitationActor, orgId: string, permission: string): Promise<string[]> {
    const memberships = await this.prisma.membership.findMany({
      where: { userId: actor.userId, orgId, status: "ACTIVE", org: { tenantId: actor.tenantId } },
      include: { role: true }
    });
    if (memberships.length === 0) {
      throw new NotFoundException();
    }
    const roles = memberships.map((membership) => membership.role.key);
    if (!hasPermission(roles, permission)) {
      throw new ForbiddenException();
    }
    return roles;
  }

  async create(
    actor: InvitationActor,
    orgId: string,
    input: { email: string; role: string; expiresInDays?: number; jobTitle?: string; responsibilities?: string }
  ): Promise<InvitationSummary & { token: string | null; emailSent?: boolean }> {
    this.assertEnabled();
    const actorRoles = await this.requireOrgPermission(actor, orgId, "org:members:invite");

    if (!(INVITABLE_ROLES as readonly string[]).includes(input.role)) {
      throw new UnprocessableEntityException("Rol no invitable");
    }
    if (!canInviteRole(actorRoles, input.role)) {
      // R-01 (AC-02): PRO o quien no sea CLIENT de esta org no invita a un dueño.
      throw new ForbiddenException("Solo un dueño de la empresa puede invitar a otro dueño");
    }
    if (input.role === "CLIENT" && !isInvitationEmailDeliveryEnabled()) {
      // R-02 (AC-04): el enlace de un dueño nunca se muestra a quien invita.
      throw new ConflictException("Invitar a un dueño requiere la entrega por correo");
    }

    const email = normalizeEmail(input.email);
    const contactHash = hashContact(email);
    const now = new Date();

    const existing = await this.prisma.orgInvitation.findFirst({
      where: { tenantId: actor.tenantId, orgId, contactHash, status: "PENDING", expiresAt: { gt: now } }
    });
    if (existing) {
      // Idempotente: el token original no es recuperable; para uno nuevo, reenviar.
      return { ...this.toSummary(existing), token: null };
    }

    const token = newToken();
    const created = await this.prisma.orgInvitation.create({
      data: {
        tenantId: actor.tenantId,
        orgId,
        inviterUserId: actor.userId,
        contactEmail: email,
        contactHash,
        roleKey: input.role,
        jobTitle: input.jobTitle || null,
        responsibilities: input.responsibilities || null,
        tokenHash: hashToken(token),
        expiresAt: invitationExpiry(input.role, input.expiresInDays, now.getTime()),
        lastSentAt: now
      }
    });
    return this.deliver(created, `${created.id}.${token}`, orgId);
  }

  async list(actor: InvitationActor, orgId: string, status?: string): Promise<InvitationSummary[]> {
    this.assertEnabled();
    await this.requireOrgPermission(actor, orgId, "org:invitations:read");
    const rows = await this.prisma.orgInvitation.findMany({
      where: { tenantId: actor.tenantId, orgId, ...(status ? { status } : {}) },
      orderBy: { createdAt: "desc" },
      take: 200
    });
    return rows.map((row) => this.toSummary(row));
  }

  async cancel(actor: InvitationActor, orgId: string, invitationId: string, reason: string): Promise<{ status: string }> {
    this.assertEnabled();
    await this.requireOrgPermission(actor, orgId, "org:invitations:cancel");
    const result = await this.prisma.orgInvitation.updateMany({
      where: { id: invitationId, tenantId: actor.tenantId, orgId, status: "PENDING" },
      data: { status: "CANCELED", canceledAt: new Date(), canceledByUserId: actor.userId, cancelReason: reason }
    });
    if (result.count === 0) {
      await this.throwNotPendingOrMissing(actor.tenantId, orgId, invitationId);
    }
    return { status: "CANCELED" };
  }

  async resend(actor: InvitationActor, orgId: string, invitationId: string): Promise<InvitationSummary & { token: string | null; emailSent?: boolean }> {
    this.assertEnabled();
    const actorRoles = await this.requireOrgPermission(actor, orgId, "org:members:invite");
    const pending = await this.prisma.orgInvitation.findFirst({ where: { id: invitationId, tenantId: actor.tenantId, orgId } });
    if (pending && !canInviteRole(actorRoles, pending.roleKey)) {
      throw new ForbiddenException("Solo un dueño de la empresa puede invitar a otro dueño");
    }
    if (pending?.roleKey === "CLIENT" && !isInvitationEmailDeliveryEnabled()) {
      throw new ConflictException("Invitar a un dueño requiere la entrega por correo");
    }
    const token = newToken();
    const now = new Date();
    const result = await this.prisma.orgInvitation.updateMany({
      where: { id: invitationId, tenantId: actor.tenantId, orgId, status: "PENDING" },
      data: {
        tokenHash: hashToken(token),
        expiresAt: invitationExpiry(pending?.roleKey ?? "WORKER", undefined, now.getTime()),
        lastSentAt: now
      }
    });
    if (result.count === 0) {
      await this.throwNotPendingOrMissing(actor.tenantId, orgId, invitationId);
    }
    const row = await this.prisma.orgInvitation.findFirst({ where: { id: invitationId, tenantId: actor.tenantId, orgId } });
    if (!row) throw new NotFoundException();
    const delivered = await this.deliver(row, `${row.id}.${token}`, orgId);
    return delivered;
  }

  /** Vista previa pública: no consume el token ni revela si el destinatario tiene cuenta. */
  async preview(token: string): Promise<{ companyName: string; roleKey: string; expiresAt: Date; recipientMasked: string }> {
    this.assertEnabled();
    const invitation = await this.findByToken(token);
    if (!invitation || invitation.status !== "PENDING" || invitation.expiresAt.getTime() <= Date.now()) {
      throw new NotFoundException();
    }
    const org = await this.prisma.org.findFirst({ where: { id: invitation.orgId, tenantId: invitation.tenantId } });
    if (!org) throw new NotFoundException();
    return {
      companyName: org.name,
      roleKey: invitation.roleKey,
      expiresAt: invitation.expiresAt,
      recipientMasked: maskEmail(invitation.contactEmail)
    };
  }

  async accept(
    actor: { userId: string },
    input: { token: string; requestId: string }
  ): Promise<{ membership: { orgId: string; role: string; status: "ACTIVE" }; next: "ONBOARDING" }> {
    this.assertEnabled();
    const invitation = await this.findByToken(input.token);
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { id: true, email: true } });
    if (!invitation || !user || normalizeEmail(user.email) !== invitation.contactEmail) {
      throw new NotFoundException();
    }
    const done = { membership: { orgId: invitation.orgId, role: invitation.roleKey, status: "ACTIVE" as const }, next: "ONBOARDING" as const };

    if (invitation.status === "ACCEPTED") {
      if (invitation.acceptedByUserId === user.id) return done;
      throw new GoneException();
    }
    if (invitation.status !== "PENDING" || invitation.expiresAt.getTime() <= Date.now()) {
      throw new GoneException();
    }

    const role = await this.prisma.role.findUnique({ where: { key: invitation.roleKey } });
    if (!role) throw new UnprocessableEntityException("Rol no disponible");

    const outcome = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.orgInvitation.updateMany({
        where: { id: invitation.id, status: "PENDING", expiresAt: { gt: new Date() } },
        data: { status: "ACCEPTED", acceptedByUserId: user.id, acceptedAt: new Date() }
      });
      if (claimed.count === 0) return "LOST_RACE" as const;

      const existing = await tx.membership.findMany({ where: { userId: user.id, orgId: invitation.orgId } });
      if (existing.some((m) => m.status !== "ACTIVE")) {
        throw new ConflictException("La membresía requiere reinstalación autorizada");
      }
      if (!existing.some((m) => m.roleId === role.id)) {
        await tx.membership.create({
          data: {
            userId: user.id,
            orgId: invitation.orgId,
            roleId: role.id,
            status: "ACTIVE",
            jobTitle: invitation.jobTitle ?? null,
            responsibilities: invitation.responsibilities ?? null
          }
        });
      }
      // La auditoría va en la misma transacción: si falla, no queda un alta sin rastro.
      await this.audit.appendInTransaction(
        {
          tenantId: invitation.tenantId,
          orgId: invitation.orgId,
          actorUserId: user.id,
          action: "membership.created",
          entityType: "Membership",
          entityId: `${user.id}:${invitation.orgId}`,
          requestId: input.requestId,
          timestamp: new Date().toISOString(),
          afterJson: { invitationId: invitation.id, role: invitation.roleKey, jobTitle: invitation.jobTitle ?? null }
        },
        tx
      );
      return "ACCEPTED" as const;
    });

    if (outcome === "LOST_RACE") {
      const current = await this.prisma.orgInvitation.findUnique({ where: { id: invitation.id } });
      if (current?.status === "ACCEPTED" && current.acceptedByUserId === user.id) return done;
      throw new GoneException();
    }
    return done;
  }


  /** Con entrega por correo activa el token solo llega al destinatario; si no, se devuelve a quien invita (BO-01). */
  private async deliver(
    row: SummaryRow,
    fullToken: string,
    orgId: string
  ): Promise<InvitationSummary & { token: string | null; emailSent?: boolean }> {
    if (!isInvitationEmailDeliveryEnabled()) {
      // Defensa adicional de AC-04: una invitación CLIENT nunca devuelve el token.
      return { ...this.toSummary(row), token: row.roleKey === "CLIENT" ? null : fullToken };
    }
    const org = await this.prisma.org.findFirst({ where: { id: orgId } });
    const base = (process.env.SEMSE_WEB_BASE_URL?.trim() || "https://semseproject.com").replace(/\/+$/, "");
    // AC-12: el token viaja en el fragmento (#token=), que el navegador no envía al servidor.
    const link = `${base}/invitations/accept#token=${encodeURIComponent(fullToken)}`;
    const company = singleLine(org?.name ?? "una empresa en SEMSE");
    // AC-07: rol en palabras y puesto, escapados.
    const roleLabel = ROLE_LABEL_ES[row.roleKey] ?? "miembro";
    const jobTitle = row.jobTitle ? singleLine(row.jobTitle) : "";
    const asWhat = jobTitle ? `${roleLabel} (${jobTitle})` : roleLabel;
    const result = await this.email.send({
      to: row.contactEmail,
      subject: `${company} te invitó a unirte en SEMSE`,
      html: `<p>${escapeHtml(company)} te invitó a unirte como ${escapeHtml(asWhat)} en SEMSE.</p><p><a href="${escapeHtml(link)}">Aceptar invitación</a></p><p>El enlace vence pronto y solo funciona para este correo. Si no lo esperabas, ignora este mensaje.</p>`,
      text: `${company} te invitó a unirte como ${asWhat} en SEMSE: ${link} (solo funciona para este correo; ignóralo si no lo esperabas)`
    });
    if (!result.sent) {
      this.logger.error("org.invitation email failed to send", { invitationId: row.id, error: result.error ?? "unknown" });
    }
    return { ...this.toSummary(row), token: null, emailSent: result.sent };
  }

  /**
   * BO-03 — registro de una cuenta NUEVA con invitación. El control del correo se prueba
   * porque el token solo viajó por email al destinatario. No crea Org: solo User + Membership
   * WORKER ACTIVE en la Org que invita, y consume la invitación de forma atómica.
   */
  async registerInvited(input: { token: string; name: string; password: string; requestId: string }) {
    if (!isInvitedRegistrationEnabled()) {
      throw new NotFoundException();
    }
    assertInvitationSecureConfig();
    const invitation = await this.findByToken(input.token);
    if (!invitation || invitation.status !== "PENDING" || invitation.expiresAt.getTime() <= Date.now()) {
      throw new NotFoundException();
    }
    const role = await this.prisma.role.findUnique({ where: { key: invitation.roleKey } });
    if (!role) throw new UnprocessableEntityException("Rol no disponible");

    const userId = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.orgInvitation.updateMany({
        where: { id: invitation.id, status: "PENDING", expiresAt: { gt: new Date() } },
        data: { status: "ACCEPTED", acceptedAt: new Date() }
      });
      if (claimed.count === 0) throw new NotFoundException();
      const existing = await tx.user.findUnique({ where: { email: invitation.contactEmail }, select: { id: true } });
      if (existing) {
        throw new ConflictException("Ya existe una cuenta con este correo; inicia sesión para aceptar la invitación");
      }
      const user = await tx.user.create({
        data: { email: invitation.contactEmail, passwordHash: hashPassword(input.password), status: "active", verificationStatus: "unverified" }
      });
      await tx.userProfile.create({ data: { userId: user.id, displayName: input.name } });
      await tx.membership.create({
        data: {
          userId: user.id,
          orgId: invitation.orgId,
          roleId: role.id,
          status: "ACTIVE",
          jobTitle: invitation.jobTitle ?? null,
          responsibilities: invitation.responsibilities ?? null
        }
      });
      await tx.orgInvitation.update({ where: { id: invitation.id }, data: { acceptedByUserId: user.id } });
      await this.audit.appendInTransaction(
        {
          tenantId: invitation.tenantId,
          orgId: invitation.orgId,
          actorUserId: user.id,
          action: "membership.created",
          entityType: "Membership",
          entityId: `${user.id}:${invitation.orgId}`,
          requestId: input.requestId,
          timestamp: new Date().toISOString(),
          afterJson: { invitationId: invitation.id, role: invitation.roleKey, jobTitle: invitation.jobTitle ?? null, source: "register-invited" }
        },
        tx
      );
      return user.id;
    });
    return this.auth.issueSession({
      userId,
      tenantId: invitation.tenantId,
      orgId: invitation.orgId,
      roles: [invitation.roleKey],
      ttlSeconds: 8 * 60 * 60,
      requestId: input.requestId
    });
  }

  private async findByToken(token: string) {
    const dot = token.indexOf(".");
    if (dot <= 0) return null;
    const id = token.slice(0, dot);
    const secret = token.slice(dot + 1);
    if (!secret) return null;
    const invitation = await this.prisma.orgInvitation.findUnique({ where: { tokenHash: hashToken(secret) } });
    return invitation && invitation.id === id ? invitation : null;
  }

  private async throwNotPendingOrMissing(tenantId: string, orgId: string, invitationId: string): Promise<never> {
    const row = await this.prisma.orgInvitation.findFirst({ where: { id: invitationId, tenantId, orgId } });
    if (!row) throw new NotFoundException();
    throw new ConflictException("La invitación ya no está pendiente");
  }

  private toSummary(row: SummaryRow): InvitationSummary {
    return {
      invitationId: row.id,
      status: row.status,
      roleKey: row.roleKey,
      jobTitle: row.jobTitle ?? null,
      responsibilities: row.responsibilities ?? null,
      recipientMasked: maskEmail(row.contactEmail),
      expiresAt: row.expiresAt,
      lastSentAt: row.lastSentAt,
      createdAt: row.createdAt
    };
  }
}
