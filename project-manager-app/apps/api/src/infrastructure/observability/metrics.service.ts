type RouteMetric = {
  requests: number;
  errors: number;
  totalDurationMs: number;
};

type EventConsumerOutcome = "completed" | "failed";

export class MetricsService {
  private readonly routeMetrics = new Map<string, RouteMetric>();
  private readonly counters = {
    httpRequestsTotal: 0,
    httpErrorsTotal: 0
  };
  private readonly outboxMetrics = {
    pendingTotal: 0,
    oldestPendingAgeSeconds: 0,
    publishLagSeconds: 0,
    deadLetterTotal: 0,
  };
  private readonly eventConsumerAttempts = new Map<string, number>();
  private readonly eventConsumerDuplicates = new Map<string, number>();
  private readonly eventConsumerDeadLetters = new Map<string, number>();
  private readonly productIntelligenceIngestRejections = new Map<string, number>();

  recordHttpRequest(input: {
    method: string;
    route: string;
    statusCode: number;
    durationMs: number;
  }): void {
    this.counters.httpRequestsTotal += 1;
    if (input.statusCode >= 500) {
      this.counters.httpErrorsTotal += 1;
    }

    const key = `${input.method} ${input.route}`;
    const current = this.routeMetrics.get(key) ?? {
      requests: 0,
      errors: 0,
      totalDurationMs: 0
    };

    current.requests += 1;
    current.totalDurationMs += input.durationMs;
    if (input.statusCode >= 500) {
      current.errors += 1;
    }

    this.routeMetrics.set(key, current);
  }

  recordOutboxSnapshot(input: {
    pendingTotal: number;
    oldestPendingAgeSeconds: number;
    deadLetterTotal: number;
  }): void {
    this.outboxMetrics.pendingTotal = input.pendingTotal;
    this.outboxMetrics.oldestPendingAgeSeconds = input.oldestPendingAgeSeconds;
    this.outboxMetrics.deadLetterTotal = input.deadLetterTotal;
  }

  recordOutboxPublishLag(seconds: number): void {
    this.outboxMetrics.publishLagSeconds = Math.max(0, seconds);
  }

  recordEventConsumerAttempt(
    consumer: string,
    outcome: EventConsumerOutcome,
  ): void {
    const key = `${consumer}\u0000${outcome}`;
    this.eventConsumerAttempts.set(
      key,
      (this.eventConsumerAttempts.get(key) ?? 0) + 1,
    );
  }

  recordEventConsumerDuplicate(consumer: string): void {
    this.eventConsumerDuplicates.set(
      consumer,
      (this.eventConsumerDuplicates.get(consumer) ?? 0) + 1,
    );
  }

  recordEventConsumerDeadLetter(consumer: string): void {
    this.eventConsumerDeadLetters.set(
      consumer,
      (this.eventConsumerDeadLetters.get(consumer) ?? 0) + 1,
    );
  }

  /** platform.product-intelligence spec, acceptance criteria: a rejected
   * ingest batch (400 — allowlist violation, oversized batch, etc.) must
   * leave a visible counter, not just an HTTP error nobody sees. */
  recordProductIntelligenceIngestRejection(reason: string): void {
    this.productIntelligenceIngestRejections.set(
      reason,
      (this.productIntelligenceIngestRejections.get(reason) ?? 0) + 1,
    );
  }

  renderPrometheus(): string {
    const lines = [
      "# HELP semse_http_requests_total Total HTTP requests handled by the API",
      "# TYPE semse_http_requests_total counter",
      `semse_http_requests_total ${this.counters.httpRequestsTotal}`,
      "# HELP semse_http_errors_total Total HTTP 5xx responses handled by the API",
      "# TYPE semse_http_errors_total counter",
      `semse_http_errors_total ${this.counters.httpErrorsTotal}`,
      "# HELP semse_http_route_requests_total Total HTTP requests per route",
      "# TYPE semse_http_route_requests_total counter",
      "# HELP semse_http_route_errors_total Total HTTP 5xx responses per route",
      "# TYPE semse_http_route_errors_total counter",
      "# HELP semse_http_route_duration_ms_avg Average response time per route in milliseconds",
      "# TYPE semse_http_route_duration_ms_avg gauge",
      "# HELP semse_outbox_pending_total Durable outbox events awaiting confirmed BullMQ ingress",
      "# TYPE semse_outbox_pending_total gauge",
      `semse_outbox_pending_total ${this.outboxMetrics.pendingTotal}`,
      "# HELP semse_outbox_oldest_pending_age_seconds Age of the oldest unresolved outbox event",
      "# TYPE semse_outbox_oldest_pending_age_seconds gauge",
      `semse_outbox_oldest_pending_age_seconds ${this.outboxMetrics.oldestPendingAgeSeconds}`,
      "# HELP semse_outbox_publish_lag_seconds Last observed outbox-to-BullMQ publish lag",
      "# TYPE semse_outbox_publish_lag_seconds gauge",
      `semse_outbox_publish_lag_seconds ${this.outboxMetrics.publishLagSeconds}`,
      "# HELP semse_event_dlq_total Durable outbox events currently in dead letter",
      "# TYPE semse_event_dlq_total gauge",
      `semse_event_dlq_total ${this.outboxMetrics.deadLetterTotal}`,
      "# HELP semse_event_consumer_attempts_total Domain event consumer attempts by outcome",
      "# TYPE semse_event_consumer_attempts_total counter",
      "# HELP semse_event_consumer_duplicates_total Idempotent duplicate deliveries skipped by consumer",
      "# TYPE semse_event_consumer_duplicates_total counter",
      "# HELP semse_event_consumer_dead_letter_total Consumer deliveries exhausted or rejected terminally",
      "# TYPE semse_event_consumer_dead_letter_total counter",
      "# HELP semse_product_intelligence_ingest_rejections_total Product Intelligence ingest batches rejected with 400, by reason",
      "# TYPE semse_product_intelligence_ingest_rejections_total counter",
      "# HELP semse_rate_limit_redis_unavailable_total Rate-limit checks that could not reach Redis, by tier and outcome (fail_closed = 503, memory_fallback = per-replica counter)",
      "# TYPE semse_rate_limit_redis_unavailable_total counter",
    ];

    for (const { tier, outcome, count } of rateLimitRedisUnavailableSnapshot()) {
      lines.push(
        `semse_rate_limit_redis_unavailable_total{tier="${escapePrometheusLabel(tier)}",outcome="${escapePrometheusLabel(outcome)}"} ${count}`,
      );
    }

    for (const [key, value] of this.eventConsumerAttempts.entries()) {
      const [consumer, outcome] = key.split("\u0000");
      lines.push(
        `semse_event_consumer_attempts_total{consumer="${escapePrometheusLabel(consumer ?? "")}",outcome="${escapePrometheusLabel(outcome ?? "")}"} ${value}`,
      );
    }

    for (const [consumer, value] of this.eventConsumerDuplicates.entries()) {
      lines.push(
        `semse_event_consumer_duplicates_total{consumer="${escapePrometheusLabel(consumer)}"} ${value}`,
      );
    }

    for (const [consumer, value] of this.eventConsumerDeadLetters.entries()) {
      lines.push(
        `semse_event_consumer_dead_letter_total{consumer="${escapePrometheusLabel(consumer)}"} ${value}`,
      );
    }

    for (const [reason, value] of this.productIntelligenceIngestRejections.entries()) {
      lines.push(
        `semse_product_intelligence_ingest_rejections_total{reason="${escapePrometheusLabel(reason)}"} ${value}`,
      );
    }

    for (const [routeKey, metric] of this.routeMetrics.entries()) {
      const [method, ...routeParts] = routeKey.split(" ");
      const route = routeParts.join(" ");
      const routeLabel = route
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\n/g, "\\n");
      lines.push(
        `semse_http_route_requests_total{method="${method}",route="${routeLabel}"} ${metric.requests}`
      );
      lines.push(
        `semse_http_route_errors_total{method="${method}",route="${routeLabel}"} ${metric.errors}`
      );
      lines.push(
        `semse_http_route_duration_ms_avg{method="${method}",route="${routeLabel}"} ${(
          metric.totalDurationMs / metric.requests
        ).toFixed(2)}`
      );
    }

    return `${lines.join("\n")}\n`;
  }
}

function escapePrometheusLabel(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n");
}

/**
 * SEC-04: rate_limit_redis_unavailable counts are kept by the throttler
 * storage (common/rate-limit-tiers.ts), which is built before Nest's DI.
 * Shared through a global registry so this file stays import-free (tests load
 * it straight from src with node's strip-types loader).
 */
const RATE_LIMIT_REDIS_UNAVAILABLE_REGISTRY = Symbol.for("semse.metrics.rateLimitRedisUnavailable");

function rateLimitRedisUnavailableSnapshot(): Array<{ tier: string; outcome: string; count: number }> {
  const registry = (globalThis as Record<symbol, unknown>)[RATE_LIMIT_REDIS_UNAVAILABLE_REGISTRY];
  if (!(registry instanceof Map)) return [];
  return [...(registry as Map<string, number>).entries()].map(([key, count]) => {
    const [tier, outcome] = key.split("\u0000");
    return { tier: tier ?? "", outcome: outcome ?? "", count };
  });
}
