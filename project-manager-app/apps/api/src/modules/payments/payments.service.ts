import { BadRequestException, ConflictException, ForbiddenException, Injectable, Optional, ServiceUnavailableException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { AuditService } from "../../infrastructure/audit/audit.service.js";
import { WorkspaceMemoryRepository } from "../knowledge/workspace-memory.repository.js";
import {
  buildPaymentWorkspaceMemoryRecord,
  buildWorkerPayoutMethodWorkspaceMemoryRecord
} from "../knowledge/workspace-memory.business-records.js";
import { PaymentsRepository } from "./payments.repository.js";
import { PaymentProviderRegistry } from "./providers/payment-provider.registry.js";
import { paymentProviderKeys, type PaymentMethodType, type PaymentProviderKey } from "./payments.types.js";
import { ProjectsService } from "../projects/projects.service.js";
import { ContractsRepository } from "../contracts/contracts.repository.js";
import { ReservationsRepository } from "../reservations/reservations.repository.js";
import { SseEventBusService } from "../../infrastructure/sse/sse-event-bus.service.js";
import { StripeConnectService } from "./stripe-connect.service.js";
import { ProjectLifecycleProjectionEventProducer } from "../domain-events/project-lifecycle-projection-event-producer.service.js";
import { OriginatorService } from "../originator/originator.service.js";
import { PaymentGovernanceService } from "./payment-governance.service.js";
import { PaymentProviderRejectedError } from "./providers/payment-provider.port.js";
import type { NotificationsService } from "../notifications/notifications.service.js";

/**
 * Maps a provider webhook event to the PaymentTxn status it confirms.
 * Covers the event types this codebase's Stripe integration actually
 * produces (see providers/stripe.provider.ts): PaymentIntents (deposits,
 * and the sandbox-simulate payout fallback), Refunds, and Transfer
 * reversals. Not verified against a live Stripe webhook subscription in
 * this session — confirm the configured event types match before relying
 * on this in production.
 */
function mapProviderEventToStatus(
  eventType: string,
  objectStatus: string | undefined
): "SUCCEEDED" | "FAILED" | "REVERSED" | undefined {
  switch (eventType) {
    case "payment_intent.succeeded":
    case "charge.succeeded":
    case "transfer.created":
      return "SUCCEEDED";
    case "payment_intent.payment_failed":
    case "payment_intent.canceled":
    case "charge.failed":
      return "FAILED";
    case "refund.updated":
    case "charge.refund.updated":
      if (objectStatus === "succeeded") return "SUCCEEDED";
      if (objectStatus === "failed") return "FAILED";
      return undefined;
    case "charge.refunded":
      return "SUCCEEDED";
    case "transfer.reversed":
      return "REVERSED";
    default:
      return undefined;
  }
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly paymentsRepository: PaymentsRepository,
    private readonly auditService: AuditService,
    private readonly paymentProviderRegistry: PaymentProviderRegistry,
    private readonly projectsService: ProjectsService,
    private readonly contractsRepository: ContractsRepository,
    private readonly reservationsRepository: ReservationsRepository,
    private readonly workspaceMemory: WorkspaceMemoryRepository,
    @Optional() private readonly sse?: SseEventBusService,
    @Optional() private readonly stripeConnect?: StripeConnectService,
    @Optional()
    private readonly lifecycleProjectionEvents?: ProjectLifecycleProjectionEventProducer,
    @Optional() private readonly originator?: OriginatorService,
    @Optional() private readonly governance?: PaymentGovernanceService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async paymentReadinessByJob(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    jobId: string;
  }) {
    const acceptedReservation = await this.reservationsRepository.findAcceptedByJob({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      roles: input.roles,
      jobId: input.jobId
    });
    const contract = await this.contractsRepository.findCurrentByJob({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      roles: input.roles,
      jobId: input.jobId
    });

    let projectLinked = false;
    try {
      await this.paymentsRepository.ensureProjectByJob(input);
      projectLinked = true;
    } catch {
      projectLinked = false;
    }

    const signedClient = Boolean(contract?.signedClientAt);
    const signedProfessional = Boolean(contract?.signedProAt);
    const checks = {
      acceptedReservation: Boolean(acceptedReservation),
      activeContract: Boolean(contract),
      signedClient,
      signedProfessional,
      projectLinked
    };
    const reasons: string[] = [];

    if (!checks.acceptedReservation) {
      reasons.push("Falta una reserva aceptada para este trabajo.");
    }
    if (!checks.activeContract) {
      reasons.push("Falta un contrato activo para habilitar el escrow.");
    }
    if (checks.activeContract && !checks.signedClient) {
      reasons.push("Falta la firma del cliente en el contrato.");
    }
    if (checks.activeContract && !checks.signedProfessional) {
      reasons.push("Falta la firma del profesional en el contrato.");
    }

    return {
      jobId: input.jobId,
      ready: reasons.length === 0,
      checks,
      reasons,
      reservationId: acceptedReservation?.id ?? null,
      contractId: contract?.id ?? null
    };
  }

  async getWorkerPayoutMethod(input: {
    tenantId: string;
    orgId: string;
    userId: string;
  }) {
    const items = await this.workspaceMemory.query({
      tenantId: input.tenantId,
      orgId: input.orgId,
      workspaceId: `worker:${input.userId}:payments`,
      kinds: ["decision"],
      tags: ["payments", "worker", "payout-method"]
    });
    const latest = items.find((item) => item.id.endsWith("worker-payout-method"));
    if (!latest?.body) {
      return null;
    }

    try {
      const parsed = JSON.parse(latest.body) as Record<string, unknown>;
      return {
        type: String(parsed.type ?? ""),
        label: String(parsed.label ?? ""),
        bankName: typeof parsed.bankName === "string" ? parsed.bankName : undefined,
        last4: typeof parsed.last4 === "string" ? parsed.last4 : undefined,
        email: typeof parsed.email === "string" ? parsed.email : undefined,
        verified: Boolean(parsed.verified),
        updatedAt: latest.updatedAtIso
      };
    } catch {
      return null;
    }
  }

  async saveWorkerPayoutMethod(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    requestId: string;
    type: "bank_account" | "debit_card" | "paypal" | "zelle" | "cashapp";
    bankName?: string;
    // 2.44 — the raw routing/account/card number never reaches this method at
    // all anymore: Stripe.js tokenizes it client-side (browser → Stripe
    // directly) before the BFF call is made. `stripeToken` and `last4` below
    // both come from that tokenization response, not from anything this
    // service could derive from raw digits.
    stripeToken?: string;
    last4?: string;
    email?: string;
  }) {
    const labelMap: Record<typeof input.type, string> = {
      bank_account: "Cuenta bancaria",
      debit_card: "Tarjeta de débito",
      paypal: "PayPal",
      zelle: "Zelle",
      cashapp: "Cash App"
    };

    // Don't trust the last4 the browser claims when we can verify it against
    // Stripe directly. verifyPayoutToken() only returns a truthy string when
    // StripeConnectService is wired up, Stripe is really configured, AND the
    // token actually resolved to a last4 — any other case (service not
    // injected, Stripe not configured/mock mode, or a token that somehow
    // lacked one) falls back to whatever the client sent, rather than
    // hard-failing outside of real deployments.
    let verifiedLast4 = input.last4;
    if (["bank_account", "debit_card"].includes(input.type) && input.stripeToken) {
      const result = await this.stripeConnect?.verifyPayoutToken(input.stripeToken);
      if (result) {
        verifiedLast4 = result;
      }
    }

    // The Stripe token itself is single-use and only needed to prove, at
    // submit time, that Stripe could tokenize the number — this record is a
    // display/status entry (see getWorkerPayoutMethod's callers), not the
    // real payout mechanism (that's the separate Stripe Connect account
    // panel on /worker/payments), so there's no product reason to retain it.
    const sanitized = {
      type: input.type,
      label: labelMap[input.type],
      bankName: input.type === "bank_account" ? input.bankName : undefined,
      last4: verifiedLast4,
      email: ["paypal", "zelle", "cashapp"].includes(input.type) ? input.email : undefined,
      verified: false
    };

    const record = buildWorkerPayoutMethodWorkspaceMemoryRecord({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      ...sanitized
    });
    await this.workspaceMemory.append(record);

    await this.auditService.append({
      id: `aud_${Date.now()}`,
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.userId,
      action: "worker.payout_method.update",
      entityType: "User",
      entityId: input.userId,
      requestId: input.requestId,
      timestamp: new Date().toISOString(),
      afterJson: {
        type: sanitized.type,
        label: sanitized.label,
        bankName: sanitized.bankName,
        last4: sanitized.last4,
        email: sanitized.email,
        verified: sanitized.verified
      }
    });

    return {
      ...sanitized,
      saved: true
    };
  }

  paymentProviderReadiness() {
    const configuredDefaultProvider = this.resolveConfiguredDefaultProvider();
    const availableProviders = this.paymentProviderRegistry.availableKeys();
    const stripeSecretConfigured = Boolean(process.env.STRIPE_SECRET_KEY?.trim());
    const stripeWebhookSecretConfigured = Boolean(process.env.STRIPE_WEBHOOK_SECRET?.trim());
    const paypalConfigured = Boolean(process.env.PAYPAL_CLIENT_ID?.trim() && process.env.PAYPAL_CLIENT_SECRET?.trim());
    const adyenConfigured = Boolean(process.env.ADYEN_API_KEY?.trim() && process.env.ADYEN_MERCHANT_ACCOUNT?.trim());
    const adyenPayoutConfigured = adyenConfigured && Boolean(process.env.ADYEN_SOURCE_BALANCE_ACCOUNT_ID?.trim());
    const productionRuntime = process.env.NODE_ENV === "production" || process.env.RAILWAY_ENVIRONMENT_NAME === "production";
    const warnings: string[] = [];

    if (configuredDefaultProvider === "stripe" && !availableProviders.includes("stripe")) {
      warnings.push("PAYMENT_PROVIDER is stripe but STRIPE_SECRET_KEY is not configured");
    }
    if (configuredDefaultProvider !== "stripe" && !availableProviders.includes(configuredDefaultProvider)) {
      warnings.push(`PAYMENT_PROVIDER is ${configuredDefaultProvider} but that provider is not implemented`);
    }
    if (productionRuntime && configuredDefaultProvider === "stripe" && !stripeWebhookSecretConfigured) {
      warnings.push("STRIPE_WEBHOOK_SECRET is required for Stripe webhooks in production");
    }
    if (productionRuntime && configuredDefaultProvider === "mock") {
      warnings.push("Production runtime is using mock payments as the default provider");
    }
    if (configuredDefaultProvider === "paypal" && !paypalConfigured) {
      warnings.push("PAYMENT_PROVIDER is paypal but PAYPAL_CLIENT_ID/PAYPAL_CLIENT_SECRET are not configured");
    }
    if (configuredDefaultProvider === "adyen" && !adyenConfigured) {
      warnings.push("PAYMENT_PROVIDER is adyen but ADYEN_API_KEY/ADYEN_MERCHANT_ACCOUNT are not configured");
    }

    return {
      configuredDefaultProvider,
      availableProviders,
      rails: [
        {
          key: "stripe",
          label: "Stripe Connect",
          clientFunding: true,
          professionalPayout: true,
          automatic: true,
          configured: stripeSecretConfigured,
          ready: availableProviders.includes("stripe") && (!productionRuntime || stripeWebhookSecretConfigured),
          requiredEnv: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"]
        },
        {
          key: "paypal",
          label: "PayPal Payouts",
          clientFunding: true,
          professionalPayout: true,
          automatic: true,
          configured: paypalConfigured,
          ready: availableProviders.includes("paypal"),
          requiredEnv: ["PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET"]
        },
        {
          key: "adyen",
          label: "Adyen Checkout / Transfers",
          clientFunding: true,
          professionalPayout: true,
          automatic: true,
          configured: adyenConfigured,
          ready: availableProviders.includes("adyen") && adyenPayoutConfigured,
          requiredEnv: ["ADYEN_API_KEY", "ADYEN_MERCHANT_ACCOUNT", "ADYEN_SOURCE_BALANCE_ACCOUNT_ID"]
        },
        {
          key: "bank-transfer",
          label: "Bank / ACH manual rail",
          clientFunding: true,
          professionalPayout: true,
          automatic: false,
          configured: true,
          ready: availableProviders.includes("bank-transfer"),
          requiredEnv: []
        },
        {
          key: "zelle",
          label: "Zelle business payout instruction",
          clientFunding: false,
          professionalPayout: true,
          automatic: false,
          configured: true,
          ready: true,
          requiredEnv: []
        },
        {
          key: "cashapp",
          label: "Cash App payout instruction",
          clientFunding: false,
          professionalPayout: true,
          automatic: false,
          configured: true,
          ready: true,
          requiredEnv: []
        }
      ],
      stripe: {
        secretConfigured: stripeSecretConfigured,
        webhookSecretConfigured: stripeWebhookSecretConfigured,
        ready: availableProviders.includes("stripe") && (!productionRuntime || stripeWebhookSecretConfigured)
      },
      paypal: {
        configured: paypalConfigured,
        ready: availableProviders.includes("paypal")
      },
      adyen: {
        configured: adyenConfigured,
        payoutConfigured: adyenPayoutConfigured,
        ready: availableProviders.includes("adyen") && adyenPayoutConfigured
      },
      mode: configuredDefaultProvider === "mock" ? "mock" : "live",
      ready: warnings.length === 0,
      warnings
    };
  }

  async deposit(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    projectId: string;
    roles?: string[];
    contractId?: string;
    amount: number;
    currency?: string;
    provider?: PaymentProviderKey;
    methodType?: PaymentMethodType;
    requestId: string;
  }) {
    if (input.amount <= 0) {
      throw new BadRequestException("deposit amount must be greater than zero");
    }

    const project = await this.paymentsRepository.ensureProject(input);
    const currency = (input.currency ?? "USD").toUpperCase();
    const provider = this.resolveProvider(input.provider);
    const methodType = input.methodType ?? "bank_transfer";
    const paymentProvider = this.paymentProviderRegistry.resolve(provider);

    // Reserve first with a placeholder providerRef, call the provider
    // second, finalize third — money must never move before the escrow
    // bookkeeping exists to receive it. See release()/refund() below for
    // the same pattern and the fuller explanation.
    const reservationRef = `pending_deposit_${project.id}_${Date.now()}`;
    const { escrow, transaction: reservation } = await this.paymentsRepository.depositFunds({
      projectId: input.projectId,
      jobId: project.jobId,
      contractId: input.contractId,
      currency,
      amount: input.amount,
      providerRef: reservationRef
    });
    await this.lifecycleProjectionEvents?.emit({
      tenantId: input.tenantId,
      orgId: input.orgId,
      projectId: input.projectId,
      sourceEventType: "payment.deposit.reserved",
      sourceEntityType: "PaymentTxn",
      sourceEntityId: reservation.id,
      actorType: "user",
      actorId: input.userId,
      correlationId: input.requestId,
    });

    const fundingIntent = await paymentProvider.createFundingIntent({
      tenantId: input.tenantId,
      projectId: input.projectId,
      provider,
      methodType,
      money: {
        amount: input.amount,
        currency
      },
      externalRef: `deposit_${project.id}_${Date.now()}`
    });

    // A funding intent almost always needs client-side confirmation (card
    // entry, 3DS) before Stripe reports it captured, so this typically stays
    // PENDING here and is finalized later by the webhook. "captured" only
    // happens synchronously for providers that don't require that step
    // (e.g. the mock provider used outside production).
    const finalStatus = fundingIntent.status === "captured" ? "SUCCEEDED" as const
      : fundingIntent.status === "failed" || fundingIntent.status === "cancelled" ? "FAILED" as const
      : undefined; // still in flight — stays PENDING, the webhook finalizes it later
    const transaction = await this.paymentsRepository.finalizeDeposit({
      transactionId: reservation.id,
      status: finalStatus,
      providerRef: fundingIntent.providerRef
    });

    if (transaction.status === "succeeded") {
      void this.originator?.evaluateMilestoneFundedTrigger({
        tenantId: input.tenantId,
        orgId: input.orgId,
        executionProjectId: input.projectId,
        requestId: input.requestId,
      }).catch(() => undefined);
    }

    await this.auditService.append({
      id: `aud_${Date.now()}`,
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.userId,
      action: "escrow.fund",
      entityType: "Escrow",
      entityId: escrow.id,
      requestId: input.requestId,
      timestamp: new Date().toISOString(),
      afterJson: {
        projectId: input.projectId,
        amount: input.amount,
        currency,
        provider,
        methodType,
        providerRef: fundingIntent.providerRef,
        legacyPaymentTxnType: "DEPOSIT",
        visibleEscrowAction: "FUND"
      }
    });

    void this.workspaceMemory.append(buildPaymentWorkspaceMemoryRecord({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      projectId: input.projectId,
      escrowId: escrow.id,
      amount: input.amount,
      currency,
      action: "funded",
    })).catch(() => undefined);
    await this.lifecycleProjectionEvents?.emit({
      tenantId: input.tenantId,
      orgId: input.orgId,
      projectId: input.projectId,
      sourceEventType: "payment.deposit.finalized",
      sourceEntityType: "PaymentTxn",
      sourceEntityId: transaction.id,
      actorType: "user",
      actorId: input.userId,
      correlationId: input.requestId,
    });

    return {
      escrow,
      transaction,
      fundingIntent
    };
  }

  async depositByJob(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    jobId: string;
    amount: number;
    currency?: string;
    provider?: PaymentProviderKey;
    methodType?: PaymentMethodType;
    requestId: string;
  }) {
    const contract = await this.contractsRepository.findCurrentByJob({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      roles: input.roles,
      jobId: input.jobId
    });
    if (!contract) {
      throw new ConflictException("escrow funding requires an active contract");
    }
    if (!contract.signedClientAt || !contract.signedProAt) {
      throw new ConflictException("escrow funding requires a fully signed contract");
    }

    const project = await this.paymentsRepository.ensureProjectByJob(input);
    const result = await this.deposit({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      roles: input.roles,
      projectId: project.id,
      contractId: contract.id,
      amount: input.amount,
      currency: input.currency,
      provider: input.provider,
      methodType: input.methodType,
      requestId: input.requestId
    });

    await this.auditService.append({
      id: `aud_${Date.now()}`,
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.userId,
      action: "escrow.fund.by_job",
      entityType: "Contract",
      entityId: contract.id,
      requestId: input.requestId,
      timestamp: new Date().toISOString(),
      afterJson: {
        jobId: input.jobId,
        projectId: project.id,
        escrowId: result.escrow.id,
        contractId: contract.id,
        amount: input.amount,
        currency: result.escrow.currency
      }
    });

    return {
      ...result,
      contract
    };
  }

  async paymentsByJob(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    jobId: string;
  }) {
    const project = await this.paymentsRepository.ensureProjectByJob(input);

    return this.projectsService.payments({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      roles: input.roles,
      projectId: project.id
    });
  }

  async escrowByJob(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    jobId: string;
  }) {
    // No project yet means no professional assigned — return null escrow
    const project = await this.paymentsRepository.findProjectByJobOptional({
      jobId: input.jobId,
      tenantId: input.tenantId
    });
    if (!project) return null;

    const contract = await this.contractsRepository.findCurrentByJob({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      roles: input.roles,
      jobId: input.jobId
    });
    const escrowSummary = await this.projectsService.escrow({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      roles: input.roles,
      projectId: project.id
    });

    return {
      ...escrowSummary,
      projectId: project.id,
      contract
    };
  }

  async release(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    milestoneId: string;
    amount?: number;
    provider?: PaymentProviderKey;
    methodType?: PaymentMethodType;
    requestId: string;
    idempotencyKey?: string;
  }) {
    const milestone = await this.paymentsRepository.ensureMilestone(input);
    const project = await this.paymentsRepository.ensureProject({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      roles: input.roles,
      projectId: milestone.projectId
    });
    const amount = input.amount ?? Number(milestone.amount);
    if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
      throw new BadRequestException("release amount must be positive and have at most two decimal places");
    }
    const key = input.idempotencyKey ?? input.requestId;
    if (!key || key.length > 200) throw new BadRequestException("invalid release idempotency key");
    const transactionId = `release_${createHash("sha256").update(JSON.stringify([input.tenantId, input.userId, key])).digest("hex")}`;
    const previous = await this.paymentsRepository.findReleaseById(transactionId);
    if (previous) {
      if (previous.milestoneId !== milestone.id || previous.amount !== amount) {
        throw new ConflictException("idempotency key was already used for a different release");
      }
      return { transaction: previous, payoutIntent: null, replayed: true };
    }
    const contract = await this.contractsRepository.findCurrentByJob({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      roles: input.roles,
      jobId: project.jobId
    });
    if (!contract) {
      throw new ConflictException("escrow release requires an active contract");
    }
    if (!contract.signedClientAt || !contract.signedProAt) {
      throw new ConflictException("escrow release requires a fully signed contract");
    }

    if (milestone.status !== "APPROVED") {
      throw new ConflictException(`milestone '${milestone.id}' must be approved before release`);
    }

    if (!this.governance) throw new ServiceUnavailableException("Payment governance is unavailable");
    const governance = await this.governance.evaluate(milestone.id, input.tenantId);
    if (!governance.canRelease) {
      throw new ConflictException({ message: "escrow release is blocked", blockers: governance.blockers });
    }

    const hasOpenDispute = await this.paymentsRepository.hasOpenDisputeForProject(milestone.projectId);
    if (hasOpenDispute) {
      throw new ConflictException("escrow release is blocked while an open dispute exists")
    }

    const escrow = await this.paymentsRepository.findEscrowByProject(milestone.projectId);

    if (!escrow) {
      throw new BadRequestException(`Escrow for project '${milestone.projectId}' not found`);
    }
    if (escrow.status !== "ACTIVE") throw new ConflictException("escrow is not active");

    const [depositedSoFar, releasedSoFar, refundedSoFar] = await Promise.all([
      this.paymentsRepository.getDepositedAmount(escrow.id),
      this.paymentsRepository.getReleasedAmount(escrow.id),
      this.paymentsRepository.getRefundedAmount(escrow.id)
    ]);
    // escrow.totalAmount is bumped optimistically at deposit reservation time
    // and never reversed if that deposit later fails — counting only
    // SUCCEEDED deposits here (same as getRefundContext()) avoids releasing
    // against money that was never actually confirmed as deposited. This is
    // a fast pre-check only; the authoritative, race-safe check happens
    // inside releaseFunds()'s own transaction below.
    const available = depositedSoFar - releasedSoFar - refundedSoFar;
    if (amount > available) {
      throw new ConflictException("insufficient escrow funds for release");
    }

    const provider = this.resolveProvider(input.provider);
    const methodType = input.methodType ?? "payout_bank";
    const paymentProvider = this.paymentProviderRegistry.resolve(provider);
    const recipient = await this.paymentsRepository.findAcceptedProfessionalByProject(milestone.projectId);
    if (!recipient) throw new ConflictException("release requires an accepted professional");
    const payoutMethod = recipient
      ? await this.getWorkerPayoutMethod({
          tenantId: input.tenantId,
          orgId: recipient.orgId ?? input.orgId,
          userId: recipient.userId
        })
      : null;

    // Reserve first (atomically re-checks + holds the balance), call the
    // payment provider second, finalize the real outcome third. Previously
    // the provider call happened before any DB reservation existed, so two
    // concurrent releases could both trigger a real Stripe transfer and only
    // one would end up with a matching DB row — see 0.14 in
    // docs/AUDIT_REMEDIATION_PLAN.md for the full incident shape.
    const reservationRef = `pending_${transactionId}`;
    const reservation = await this.paymentsRepository.releaseFunds({
      transactionId,
      escrowId: escrow.id,
      milestoneId: milestone.id,
      amount,
      providerRef: reservationRef
    });
    await this.lifecycleProjectionEvents?.emit({
      tenantId: input.tenantId,
      orgId: input.orgId,
      projectId: milestone.projectId,
      sourceEventType: "payment.release.reserved",
      sourceEntityType: "PaymentTxn",
      sourceEntityId: reservation.id,
      actorType: "user",
      actorId: input.userId,
      correlationId: input.requestId,
    });

    let payoutIntent;
    try {
      payoutIntent = await paymentProvider.createPayoutIntent({
        tenantId: input.tenantId,
        projectId: milestone.projectId,
        milestoneId: milestone.id,
        recipientUserId: recipient?.userId,
        provider,
        methodType,
        money: {
          amount,
          currency: escrow.currency
        },
        externalRef: reservation.id,
        metadata: {
          recipientEmail: recipient?.email,
          payoutMethodType: payoutMethod?.type,
          paypalEmail: payoutMethod?.type === "paypal" ? payoutMethod.email : undefined,
          zelleHandle: payoutMethod?.type === "zelle" ? payoutMethod.email : undefined,
          cashAppTag: payoutMethod?.type === "cashapp" ? payoutMethod.email : undefined,
          bankName: payoutMethod?.type === "bank_account" ? payoutMethod.bankName : undefined,
          last4: payoutMethod?.last4
        }
      });
    } catch (err) {
      if (err instanceof PaymentProviderRejectedError) {
        // The provider refused before attempting to move any money — not
        // ambiguous, so the reservation must not stay PENDING forever (it
        // would otherwise permanently block this milestone via
        // releaseFunds()'s milestoneHeld guard). Finalize as FAILED so a
        // corrected retry (e.g. after the recipient connects Stripe) can
        // proceed.
        await this.paymentsRepository.finalizeRelease({
          transactionId: reservation.id,
          milestoneId: milestone.id,
          status: "FAILED"
        });
        throw new ConflictException({ message: err.message, transactionId: reservation.id });
      }
      // Anything else (network timeout, in-flight API error) does not
      // establish that the provider failed to move money. Keep the durable
      // hold; retries with this key only return its state.
      throw new ServiceUnavailableException({
        message: "Payment outcome requires reconciliation; funds remain reserved",
        transactionId: reservation.id
      });
    }

    // "paid"/synchronous providers finalize now; anything still in flight
    // ("processing"/"pending") stays reserved until the webhook confirms it.
    const finalStatus = payoutIntent.status === "paid" ? "SUCCEEDED" as const
      : payoutIntent.status === "failed" || payoutIntent.status === "cancelled" ? "FAILED" as const
      : undefined; // still processing — stays PENDING, the webhook finalizes it later
    const transaction = await this.paymentsRepository.finalizeRelease({
      transactionId: reservation.id,
      milestoneId: milestone.id,
      status: finalStatus,
      providerRef: payoutIntent.providerRef
    });

    await this.auditService.append({
      id: `aud_${Date.now()}`,
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.userId,
      action: "escrow.release",
      entityType: "PaymentTxn",
      entityId: transaction.id,
      requestId: input.requestId,
      timestamp: new Date().toISOString(),
      afterJson: {
        milestoneId: milestone.id,
        projectId: milestone.projectId,
        contractId: contract.id,
        amount,
        status: transaction.status
      }
    });

    if (transaction.status === "succeeded") {
      // Fire-and-forget, same as the other workspaceMemory.append call sites
      // in this file (deposit(), line ~479): the transfer and DB finalize
      // above already succeeded, so a workspace-memory write failure here
      // must not turn into a 500 for a request whose money already moved.
      void this.workspaceMemory.append(buildPaymentWorkspaceMemoryRecord({
        tenantId: input.tenantId,
        orgId: input.orgId,
        userId: input.userId,
        projectId: milestone.projectId,
        milestoneId: milestone.id,
        escrowId: escrow.id,
        transactionId: transaction.id,
        amount,
        currency: escrow.currency,
        action: "released",
    })).catch(() => undefined);

    this.sse?.emit(`project:${milestone.projectId}`, "payment.released", {
      milestoneId: milestone.id,
      projectId: milestone.projectId,
      amount,
      currency: escrow.currency,
      transactionId: transaction.id,
    });

    // Notify the paid professional. This is the single canonical release
    // path (manual release and EscrowReleaseService.tryAutoRelease both
    // call here), so this is the one place that needs to send it.
    void this.notifications?.handleEvent({
      tenantId: input.tenantId,
      eventType: "payment.released",
      payload: {
        proUserId: recipient?.userId,
        milestoneId: milestone.id,
        projectId: milestone.projectId,
        amount,
        currency: escrow.currency,
      },
    }).catch(() => undefined);
    }
    await this.lifecycleProjectionEvents?.emit({
      tenantId: input.tenantId,
      orgId: input.orgId,
      projectId: milestone.projectId,
      sourceEventType: "payment.release.finalized",
      sourceEntityType: "PaymentTxn",
      sourceEntityId: transaction.id,
      actorType: "user",
      actorId: input.userId,
      correlationId: input.requestId,
    });

    return {
      transaction,
      payoutIntent
    };
  }

  async refund(input: {
    tenantId: string;
    orgId: string;
    userId: string;
    roles: string[];
    projectId?: string;
    escrowId?: string;
    amount: number;
    reason: string;
    provider?: PaymentProviderKey;
    methodType?: PaymentMethodType;
    requestId: string;
  }) {
    if (!input.roles.includes("OPS_ADMIN")) {
      throw new ForbiddenException("escrow refund requires OPS_ADMIN");
    }
    if (!input.projectId && !input.escrowId) {
      throw new BadRequestException("projectId or escrowId is required");
    }
    if (input.amount <= 0) {
      throw new BadRequestException("refund amount must be greater than zero");
    }

    const context = await this.paymentsRepository.getRefundContext(input);
    if (input.amount > context.refundable) {
      throw new ConflictException("insufficient escrow funds for refund");
    }

    const provider = this.resolveProvider(input.provider);
    const methodType = input.methodType ?? "bank_transfer";
    const paymentProvider = this.paymentProviderRegistry.resolve(provider);

    // Same reserve-then-call-then-finalize ordering as release() above.
    const reservationRef = `pending_refund_${context.escrowId}_${Date.now()}`;
    const reservation = await this.paymentsRepository.refundFunds({
      escrowId: context.escrowId,
      amount: input.amount,
      providerRef: reservationRef
    });
    await this.lifecycleProjectionEvents?.emit({
      tenantId: input.tenantId,
      orgId: input.orgId,
      projectId: context.projectId,
      sourceEventType: "payment.refund.reserved",
      sourceEntityType: "PaymentTxn",
      sourceEntityId: reservation.id,
      actorType: "user",
      actorId: input.userId,
      correlationId: input.requestId,
    });

    let refundIntent;
    try {
      refundIntent = await paymentProvider.createRefundIntent({
        tenantId: input.tenantId,
        projectId: context.projectId,
        provider,
        methodType,
        money: {
          amount: input.amount,
          currency: context.currency
        },
        externalRef: reservationRef,
        originalProviderRef: context.originalProviderRef,
        metadata: {
          escrowId: context.escrowId,
          reason: input.reason
        }
      });
    } catch (err) {
      await this.paymentsRepository.finalizeRefund({
        transactionId: reservation.id,
        escrowId: context.escrowId,
        status: "FAILED"
      });
      throw err;
    }

    const finalStatus = refundIntent.status === "succeeded" ? "SUCCEEDED" as const
      : refundIntent.status === "failed" || refundIntent.status === "cancelled" ? "FAILED" as const
      : undefined; // still processing — stays PENDING, the webhook finalizes it later
    const transaction = await this.paymentsRepository.finalizeRefund({
      transactionId: reservation.id,
      escrowId: context.escrowId,
      status: finalStatus,
      providerRef: refundIntent.providerRef
    });

    const escrowSummary = await this.projectsService.escrow({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      roles: input.roles,
      projectId: context.projectId
    });

    await this.auditService.append({
      id: `aud_${Date.now()}`,
      tenantId: input.tenantId,
      orgId: input.orgId,
      actorUserId: input.userId,
      action: "escrow.refund",
      entityType: "PaymentTxn",
      entityId: transaction.id,
      requestId: input.requestId,
      timestamp: new Date().toISOString(),
      afterJson: {
        projectId: context.projectId,
        escrowId: context.escrowId,
        amount: input.amount,
        currency: context.currency,
        reason: input.reason,
        provider,
        providerRef: refundIntent.providerRef
      }
    });

    void this.workspaceMemory.append(buildPaymentWorkspaceMemoryRecord({
      tenantId: input.tenantId,
      orgId: input.orgId,
      userId: input.userId,
      projectId: context.projectId,
      escrowId: context.escrowId,
      transactionId: transaction.id,
      amount: input.amount,
      currency: context.currency,
      action: "refunded",
    })).catch(() => undefined);

    this.sse?.emit(`project:${context.projectId}`, "payment.refunded", {
      projectId: context.projectId,
      escrowId: context.escrowId,
      amount: input.amount,
      currency: context.currency,
      transactionId: transaction.id,
    });
    await this.lifecycleProjectionEvents?.emit({
      tenantId: input.tenantId,
      orgId: input.orgId,
      projectId: context.projectId,
      sourceEventType: "payment.refund.finalized",
      sourceEntityType: "PaymentTxn",
      sourceEntityId: transaction.id,
      actorType: "user",
      actorId: input.userId,
      correlationId: input.requestId,
    });

    return {
      ...escrowSummary,
      transaction,
      refundIntent
    };
  }

  /**
   * Reconciles a PaymentTxn against its provider's confirmed outcome. Was a
   * pure no-op before (0.13 in docs/AUDIT_REMEDIATION_PLAN.md) — verified
   * the signature and threw the payload away. Now looks the transaction up
   * by providerRef and applies the real status via
   * PaymentsRepository.reconcileTransactionStatus(), which is itself
   * idempotent (only updates rows still PENDING).
   */
  async webhook(input: {
    event?: string;
    providerRef?: string;
    type?: string;
    data?: { object?: { id?: string; status?: string; metadata?: Record<string, string> } };
    requestId: string;
  }) {
    const eventType = input.type ?? input.event ?? "unknown";
    const providerRef = input.data?.object?.id ?? input.providerRef;
    const objectStatus = input.data?.object?.status;

    if (!providerRef) {
      return { accepted: true, event: eventType, providerRef: "n/a", requestId: input.requestId, reconciled: false };
    }

    // Stripe Connect account activation — previously only synced when
    // someone opened Connect settings and triggered it manually.
    if (eventType === "account.updated") {
      const synced = await this.stripeConnect?.syncAccountStatusByStripeAccountId(providerRef).catch(() => null);
      return { accepted: true, event: eventType, providerRef, requestId: input.requestId, reconciled: Boolean(synced) };
    }

    const targetStatus = mapProviderEventToStatus(eventType, objectStatus);
    if (!targetStatus) {
      return { accepted: true, event: eventType, providerRef, requestId: input.requestId, reconciled: false };
    }

    const metadata = input.data?.object?.metadata;
    const release = eventType === "transfer.created" && metadata?.semse_external_ref &&
      metadata.semse_tenant_id && metadata.semse_project_id && metadata.semse_milestone_id
      ? { id: metadata.semse_external_ref, tenantId: metadata.semse_tenant_id,
          projectId: metadata.semse_project_id, milestoneId: metadata.semse_milestone_id }
      : undefined;
    const result = await this.paymentsRepository.reconcileTransactionStatus({
      providerRef, status: targetStatus, release,
      expectedType: eventType.startsWith("transfer.") ? "RELEASE" : eventType.includes("refund") ? "REFUND" : "DEPOSIT"
    });
    if (result.reconciled && result.transaction) {
      await this.lifecycleProjectionEvents?.emit({
        tenantId: result.transaction.tenantId,
        orgId: "system",
        projectId: result.transaction.projectId,
        sourceEventType: `payment.webhook.${eventType}`,
        sourceEntityType: "PaymentTxn",
        sourceEntityId: result.transaction.id,
        actorType: "webhook",
        actorId: providerRef,
        correlationId: input.requestId,
      });
    }
    return {
      accepted: true,
      event: eventType,
      providerRef,
      requestId: input.requestId,
      reconciled: result.reconciled
    };
  }

  private resolveProvider(provider?: PaymentProviderKey): PaymentProviderKey {
    const resolved = provider ?? this.resolveConfiguredDefaultProvider();
    if (resolved === "mock" && (process.env.NODE_ENV === "production" || process.env.RAILWAY_ENVIRONMENT_NAME)) {
      throw new ServiceUnavailableException("Mock payments are disabled in deployed environments");
    }
    return resolved;
  }

  private resolveConfiguredDefaultProvider(): PaymentProviderKey {
    const configured = (process.env.PAYMENT_PROVIDER ?? process.env.SEMSE_PAYMENT_PROVIDER ?? "mock").trim();
    if ((paymentProviderKeys as readonly string[]).includes(configured)) {
      return configured as PaymentProviderKey;
    }
    throw new BadRequestException(`unsupported payment provider '${configured}'`);
  }
}
