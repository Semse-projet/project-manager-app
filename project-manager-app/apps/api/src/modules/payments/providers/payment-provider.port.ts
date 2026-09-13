import type {
  FundingIntentRecord,
  Money,
  PayoutIntentRecord,
  RefundIntentRecord,
  PaymentMethodType,
  PaymentProviderKey
} from "../payments.types.js";

export type CreateFundingIntentInput = {
  tenantId: string;
  projectId: string;
  provider: PaymentProviderKey;
  methodType: PaymentMethodType;
  money: Money;
  externalRef: string;
  metadata?: Record<string, unknown>;
};

export type CreatePayoutIntentInput = {
  tenantId: string;
  projectId: string;
  milestoneId?: string;
  recipientUserId?: string;  // contractor's userId for per-account payout with platform fee
  provider: PaymentProviderKey;
  methodType: PaymentMethodType;
  money: Money;
  externalRef: string;
  metadata?: Record<string, unknown>;
};

export type CreateRefundIntentInput = {
  tenantId: string;
  projectId: string;
  provider: PaymentProviderKey;
  methodType: PaymentMethodType;
  money: Money;
  externalRef: string;
  originalProviderRef?: string;
  metadata?: Record<string, unknown>;
};

export interface PaymentProviderPort {
  readonly key: PaymentProviderKey;
  createFundingIntent(input: CreateFundingIntentInput): Promise<FundingIntentRecord>;
  createPayoutIntent(input: CreatePayoutIntentInput): Promise<PayoutIntentRecord>;
  createRefundIntent(input: CreateRefundIntentInput): Promise<RefundIntentRecord>;
}

/**
 * A provider refused the request before attempting to move any money — e.g.
 * no active Stripe Connect account for the recipient. Unlike a network
 * timeout or an in-flight API error, this is not ambiguous: nothing was
 * attempted, so it is safe (and necessary) to finalize the reservation as
 * FAILED instead of leaving it PENDING forever. Providers must throw this
 * specific class for pre-flight refusals, not a generic Error, so callers
 * can tell the two failure shapes apart.
 */
export class PaymentProviderRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentProviderRejectedError";
  }
}
