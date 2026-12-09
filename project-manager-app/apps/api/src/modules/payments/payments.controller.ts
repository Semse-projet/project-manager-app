import { BadRequestException, Body, Controller, Get, Param, Post, RawBody, Req, ServiceUnavailableException } from "@nestjs/common";
import { depositEscrowSchema, paymentsWebhookSchema, refundEscrowSchema, releaseEscrowSchema } from "@semse/schemas";
import { z } from "zod";
import { ok } from "../../common/api-response.js";
import { toVisibleContract, toVisibleEscrow, toVisiblePaymentTxn } from "../../common/visible-response.js";
import { RequirePermissions } from "../../common/permissions.decorator.js";
import { Public } from "../../common/public.decorator.js";
import { resolveRequestContext } from "../../common/request-context.js";
import { resolveRequestId } from "../../common/request-id.js";
import { PaymentsService } from "./payments.service.js";
import { resolveStripeWebhookMode, verifyStripeWebhookSignature } from "./stripe-webhook-signature.js";
import { RateLimitTier } from "../../common/rate-limit-tiers.js";

// 2.44 — bank_account/debit_card no longer accept a raw routingNumber/
// accountNumber/card number at all. Stripe.js tokenizes those client-side
// (stripe.createToken, browser → Stripe's servers directly) before this
// endpoint is ever called; only the resulting token id and the last4 Stripe's
// own response includes reach our BFF/backend. See AUDIT_REMEDIATION_PLAN.md.
function readIdempotencyKey(headers: Record<string, unknown> | undefined): string | undefined {
  const raw = headers?.["idempotency-key"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

const workerPayoutMethodSchema = z.object({
  type: z.enum(["bank_account", "debit_card", "paypal", "zelle", "cashapp"]),
  bankName: z.string().trim().min(1).optional(),
  stripeToken: z.string().trim().min(1).optional(),
  last4: z.string().trim().optional(),
  email: z.string().trim().optional()
}).strict();

@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get("v1/workers/me/payout-method")
  @RateLimitTier("finance")
  @RequirePermissions("workers:read")
  async workerPayoutMethod(@Req() req: { headers?: Record<string, unknown> }) {
    const actor = resolveRequestContext(req);
    const result = await this.paymentsService.getWorkerPayoutMethod({
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      userId: actor.userId
    });
    return ok(resolveRequestId(req.headers ?? {}), result);
  }

  @Post("v1/workers/me/payout-method")
  @RateLimitTier("finance")
  @RequirePermissions("workers:write")
  async saveWorkerPayoutMethod(
    @Req() req: { headers?: Record<string, unknown> },
    @Body() body: Record<string, unknown>
  ) {
    const parsed = workerPayoutMethodSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.paymentsService.saveWorkerPayoutMethod({
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      userId: actor.userId,
      requestId,
      ...parsed.data
    });
    return ok(requestId, result);
  }

  @Post("v1/projects/:projectId/escrow/deposit")
  @RateLimitTier("finance")
  @RequirePermissions("projects:financials:write")
  async deposit(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("projectId") projectId: string,
    @Body() body: Record<string, unknown>
  ) {
    const parsed = depositEscrowSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.paymentsService.deposit({
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      userId: actor.userId,
      roles: actor.roles,
      projectId,
      amount: parsed.data.amount,
      currency: parsed.data.currency,
      provider: parsed.data.provider,
      methodType: parsed.data.methodType,
      requestId
    });

    return ok(requestId, {
      ...result,
      escrow: toVisibleEscrow(result.escrow),
      transaction: toVisiblePaymentTxn(result.transaction)
    });
  }

  @Post("v1/jobs/:jobId/escrow/fund")
  @RateLimitTier("finance")
  @RequirePermissions("projects:financials:write")
  async fundByJob(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("jobId") jobId: string,
    @Body() body: Record<string, unknown>
  ) {
    const parsed = depositEscrowSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.paymentsService.depositByJob({
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      userId: actor.userId,
      roles: actor.roles,
      jobId,
      amount: parsed.data.amount,
      currency: parsed.data.currency,
      provider: parsed.data.provider,
      methodType: parsed.data.methodType,
      requestId
    });

    return ok(requestId, {
      ...result,
      escrow: toVisibleEscrow(result.escrow),
      transaction: toVisiblePaymentTxn(result.transaction),
      contract: toVisibleContract(result.contract)
    });
  }

  @Get("v1/jobs/:jobId/payments")
  @RateLimitTier("finance")
  @RequirePermissions("jobs:read")
  async listByJob(@Req() req: { headers?: Record<string, unknown> }, @Param("jobId") jobId: string) {
    const actor = resolveRequestContext(req);
    const result = await this.paymentsService.paymentsByJob({
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      userId: actor.userId,
      roles: actor.roles,
      jobId
    });

    return ok(resolveRequestId(req.headers ?? {}), result.map((item) => toVisiblePaymentTxn(item)));
  }

  @Get("v1/jobs/:jobId/payment-readiness")
  @RateLimitTier("finance")
  @RequirePermissions("jobs:read")
  async paymentReadinessByJob(@Req() req: { headers?: Record<string, unknown> }, @Param("jobId") jobId: string) {
    const actor = resolveRequestContext(req);
    const result = await this.paymentsService.paymentReadinessByJob({
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      userId: actor.userId,
      roles: actor.roles,
      jobId
    });

    return ok(resolveRequestId(req.headers ?? {}), result);
  }

  @Get("v1/jobs/:jobId/escrow")
  @RateLimitTier("finance")
  @RequirePermissions("projects:financials:read")
  async escrowByJob(@Req() req: { headers?: Record<string, unknown> }, @Param("jobId") jobId: string) {
    const actor = resolveRequestContext(req);
    const result = await this.paymentsService.escrowByJob({
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      userId: actor.userId,
      roles: actor.roles,
      jobId
    });

    if (!result) {
      return ok(resolveRequestId(req.headers ?? {}), null);
    }

    return ok(resolveRequestId(req.headers ?? {}), {
      ...result,
      escrow: toVisibleEscrow(result.escrow),
      contract: toVisibleContract(result.contract)
    });
  }

  @Get("v1/payments/provider-readiness")
  @RateLimitTier("finance")
  @RequirePermissions("projects:financials:read")
  async providerReadiness(@Req() req: { headers?: Record<string, unknown> }) {
    return ok(resolveRequestId(req.headers ?? {}), this.paymentsService.paymentProviderReadiness());
  }

  @Post("v1/milestones/:milestoneId/escrow/release")
  @RateLimitTier("finance")
  @RequirePermissions("projects:financials:write")
  async release(
    @Req() req: { headers?: Record<string, unknown> },
    @Param("milestoneId") milestoneId: string,
    @Body() body: Record<string, unknown>
  ) {
    const parsed = releaseEscrowSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.paymentsService.release({
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      userId: actor.userId,
      roles: actor.roles,
      milestoneId,
      amount: parsed.data.amount,
      provider: parsed.data.provider,
      methodType: parsed.data.methodType,
      requestId,
      idempotencyKey: readIdempotencyKey(req.headers)
    });

    return ok(requestId, {
      ...result,
      transaction: toVisiblePaymentTxn(result.transaction)
    });
  }

  @Post("v1/escrow/refund")
  @RateLimitTier("finance")
  @RequirePermissions("projects:financials:write")
  async refund(
    @Req() req: { headers?: Record<string, unknown> },
    @Body() body: Record<string, unknown>
  ) {
    const parsed = refundEscrowSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const actor = resolveRequestContext(req);
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.paymentsService.refund({
      tenantId: actor.tenantId,
      orgId: actor.orgId,
      userId: actor.userId,
      roles: actor.roles,
      requestId,
      ...parsed.data
    });

    return ok(requestId, {
      ...result,
      escrow: toVisibleEscrow(result.escrow),
      transaction: toVisiblePaymentTxn(result.transaction)
    });
  }

  @Post("v1/payments/webhook")
  @Public()
  async webhook(
    @Req() req: { headers?: Record<string, unknown> },
    @Body() body: Record<string, unknown>,
    @RawBody() rawBody?: Buffer,
  ) {
    const requestId = resolveRequestId(req.headers ?? {});

    const webhookMode = resolveStripeWebhookMode(process.env);
    if (webhookMode === "reject") {
      throw new ServiceUnavailableException(
        "STRIPE_WEBHOOK_SECRET is not configured (set STRIPE_WEBHOOK_ALLOW_UNSIGNED=true only for local, non-production testing)",
      );
    }

    if (webhookMode === "verify") {
      const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET!.trim();
      const signature = req.headers?.["stripe-signature"];
      const signatureHeader = Array.isArray(signature)
        ? signature.join(",")
        : typeof signature === "string"
          ? signature
          : undefined;
      if (!signatureHeader) {
        throw new BadRequestException("Missing Stripe-Signature header");
      }
      if (!rawBody) {
        throw new BadRequestException("Raw request body required for Stripe webhook signature verification");
      }
      const validSignature = verifyStripeWebhookSignature({
        payload: rawBody,
        signatureHeader,
        secret: webhookSecret,
      });
      if (!validSignature) {
        throw new BadRequestException("Invalid Stripe-Signature header");
      }
    }

    const parsed = paymentsWebhookSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    return ok(requestId, await this.paymentsService.webhook({ ...parsed.data, requestId }));
  }
}
