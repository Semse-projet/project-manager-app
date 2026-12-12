// ── Fatal error helpers (defined before imports so they work during init) ────
function serializeError(err) {
  if (err instanceof Error) {
    return { name: err.name, message: err.message, stack: err.stack, cause: err.cause };
  }
  return { type: typeof err, value: String(err) };
}

function logFatal(label, err, meta) {
  console.error(JSON.stringify({
    level: "fatal",
    service: "semse-worker",
    label,
    error: serializeError(err),
    meta: meta ?? {},
    timestamp: new Date().toISOString(),
    pid: process.pid,
    nodeEnv: process.env.NODE_ENV ?? "unknown",
  }));
}

function maskRedisUrl(value) {
  return value ? value.replace(/:[^:@]+@/, ":***@") : "MISSING";
}

process.on("uncaughtException", (err) => {
  logFatal("uncaughtException", err);
  process.exit(1);
});
process.on("unhandledRejection", (reason) => {
  logFatal("unhandledRejection", reason instanceof Error ? reason : new Error(String(reason)));
  process.exit(1);
});

import { config as dotenvConfig } from "dotenv";
import { setTimeout as sleep } from "node:timers/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { hostname } from "node:os";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import pino from "pino";
import { executeGovernedAgentRun } from "@semse/agents";
// Instala los verificadores spawnSync del verification loop (SPEC-AGT-001) —
// solo entrypoints server-side; el bundle web no debe cargar node:child_process.
import "@semse/agents/verifiers";
import {
  buildIdentityHeaders,
  getDeployProvenance,
  parseRoleList,
  SEMSE_AGENT_RUN_QUEUE,
  SEMSE_BOOTSTRAP_HEADER_NAME,
  SEMSE_DEVELOPER_RUNTIME_QUEUE,
  SEMSE_DOMAIN_EVENT_QUEUE,
  SEMSE_TRACE_HEADER_NAME,
  validateWorkerEnv
} from "@semse/shared";
import { describeError, getCurrentTraceId, processJobWithLogging } from "./observability/job-logging.mjs";
import { executeSpecializedWorkerRun, shouldUseSpecializedWorkerHandler } from "./agent-run-handlers.mjs";
import { isRestrictedTenant, TENANT_CAPABILITY_DENY_REASON } from "./tenant-capability.mjs";
import { loadClaimedJobContext } from "./claimed-job-context.mjs";
import { processDomainEventQueueJob } from "./domain-event-worker.mjs";
import { executeDeveloperRuntimeJob } from "./modules/developer-runtime/runtime.executor.mjs";
import { runCurator } from "./modules/curator/curator.service.mjs";
import { setupPermanentLoops } from "./modules/autonomy-loops/loops.scheduler.mjs";

const workerDir = dirname(fileURLToPath(import.meta.url));
dotenvConfig({ path: resolve(workerDir, "..", ".env"), override: false });
dotenvConfig({ path: resolve(workerDir, "..", "..", "api", ".env"), override: false });
dotenvConfig({ path: resolve(workerDir, "..", "..", "web", ".env.local"), override: false });
if (!process.env.SEMSE_API_URL && process.env.SEMSE_API_BASE_URL) {
  process.env.SEMSE_API_URL = process.env.SEMSE_API_BASE_URL;
}

const logger = pino({ name: "semse-worker" });
const env = validateWorkerEnv(process.env);
const START_RUN_RETRY_DELAYS_MS = [150, 400, 900];
const START_STABILIZATION_DELAY_MS = 250;
const WORKER_LOCK_TTL_MS = 30_000;
const WORKER_LOCK_RETRY_MS = 1_500;

const config = {
  apiBaseUrl: env.SEMSE_API_URL,
  redisUrl: env.REDIS_URL,
  bootstrapToken: env.SEMSE_BOOTSTRAP_TOKEN ?? null,
  workerId: env.SEMSE_WORKER_ID ?? `worker-local-${process.pid}`,
  tenantId: env.SEMSE_TENANT_ID,
  userId: env.SEMSE_USER_ID,
  orgId: env.SEMSE_ORG_ID,
  roles: env.SEMSE_ROLES,
  heartbeatIntervalMs: env.SEMSE_HEARTBEAT_MS,
  runDurationMs: env.SEMSE_RUN_SIM_MS,
  failRate: env.SEMSE_FAIL_RATE,
  reclaimIntervalMs: env.SEMSE_RECLAIM_MS,
  staleAfterMs: env.SEMSE_STALE_AFTER_MS,
  agentType: env.SEMSE_AGENT_TYPE ?? undefined
};

const connection = new Redis(config.redisUrl, {
  maxRetriesPerRequest: null
});

const RESERVATION_SWEEP_INTERVAL_MS = 60_000;
const LIVE_SESSION_SWEEP_INTERVAL_MS = 60_000;
const CONTRIBUTOR_EXTRACTION_SWEEP_INTERVAL_MS = 60_000;
const CURATOR_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1_000; // check every 6h, curator decides if 7d passed
const PI_RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1_000; // PI-03.2: retención diaria
const PI_ENGINES_INTERVAL_MS = 6 * 60 * 60 * 1_000; // PI-07/08: engines cada 6h
const LIEN_DEADLINE_CHECK_INTERVAL_MS = 60 * 60 * 1_000; // m2.1-lien-rights: cada hora
const WEATHER_CHECK_INTERVAL_MS = 60 * 60 * 1_000; // m2.3-weather: cada hora
const PAYMENTS_RECONCILE_INTERVAL_MS = 15 * 60 * 1_000; // ADR-041 2b: PENDING estancados, cada 15 min
const OWNER_REVIEW_SENDS_INTERVAL_MS = 5 * 60 * 1_000; // owner-email-confirmation: correo del jueves y recordatorios, cada 5 min

let shouldStop = false;
let reclaimTimer;
let reservationSweepTimer;
let liveSessionSweepTimer;
let contributorExtractionSweepTimer;
let curatorTimer;
let piRetentionTimer;
let lienDeadlineTimer;
let weatherCheckTimer;
let paymentsReconcileTimer;
let ownerReviewSendsTimer;
let piEnginesTimer;
let authState = {
  accessToken: null,
  refreshToken: null
};

process.on("SIGINT", () => {
  shouldStop = true;
  console.log(JSON.stringify({ level: "info", service: "semse-worker", label: "SIGINT", timestamp: new Date().toISOString() }));
});

process.on("SIGTERM", () => {
  shouldStop = true;
  console.log(JSON.stringify({ level: "info", service: "semse-worker", label: "SIGTERM", timestamp: new Date().toISOString() }));
});

async function acquireWorkerLock() {
  const lockKey = `semse:worker-lock:${config.workerId}`;
  const holderId = `${hostname()}:${process.pid}:${Date.now()}`;
  while (!shouldStop) {
    const set = await connection.set(lockKey, holderId, "PX", WORKER_LOCK_TTL_MS, "NX");
    if (set) break;

    const holder = await connection.get(lockKey);
    logger.info(
      { lockKey, holder, retryMs: WORKER_LOCK_RETRY_MS },
      "another worker with same workerId is running — waiting for lock"
    );
    await sleep(WORKER_LOCK_RETRY_MS);
  }

  if (shouldStop) {
    throw new Error("worker stopped before lock acquisition");
  }

  // Refresh lock on a short interval so it doesn't expire while we're alive
  const lockTimer = setInterval(async () => {
    const refreshed = await connection.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end",
      1,
      lockKey,
      holderId,
      String(WORKER_LOCK_TTL_MS)
    );
    if (refreshed !== 1 && !shouldStop) {
      logger.error({ lockKey }, "worker lock lost — stopping worker");
      shouldStop = true;
    }
  }, WORKER_LOCK_TTL_MS / 3);
  return async () => {
    clearInterval(lockTimer);
    await connection.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      1,
      lockKey,
      holderId
    );
  };
}

async function main() {
  // ── Startup diagnostic — shows config state without secret values ──────────
  // ADR-030: worker has no HTTP surface to expose /health-style provenance
  // on, so gitSha/buildTime are logged at boot instead — queryable via
  // `railway logs` the same way API/Web expose theirs over HTTP.
  const { gitSha, buildTime, deploymentId, environment, imageDigest } = getDeployProvenance();
  console.log(JSON.stringify({
    level: "info",
    service: "semse-worker",
    label: "startup",
    timestamp: new Date().toISOString(),
    pid: process.pid,
    nodeEnv: process.env.NODE_ENV,
    gitSha,
    buildTime,
    deploymentId,
    environment,
    imageDigest,
    apiBaseUrl: config.apiBaseUrl,
    redisUrl: maskRedisUrl(config.redisUrl),
    authSecret: env.AUTH_SECRET ? `SET(len=${env.AUTH_SECRET.length})` : "NOT_SET",
    bootstrapToken: config.bootstrapToken ? "SET" : "NOT_SET",
    workerId: config.workerId,
    tenantId: config.tenantId,
    userId: config.userId,
    roles: config.roles,
    domainEventConsumersEnabled: env.SEMSE_EVENT_CONSUMERS_ENABLED === "true",
  }));

  await ensureAuthSession();
  const releaseLock = await acquireWorkerLock();

  logger.info(
    {
      workerId: config.workerId,
      apiBaseUrl: config.apiBaseUrl,
      redisUrl: maskRedisUrl(config.redisUrl),
      heartbeatIntervalMs: config.heartbeatIntervalMs,
      runDurationMs: config.runDurationMs,
      reclaimIntervalMs: config.reclaimIntervalMs,
      staleAfterMs: config.staleAfterMs,
      agentType: config.agentType ?? "any",
      queue: SEMSE_AGENT_RUN_QUEUE
    },
    "worker started"
  );

  const worker = new Worker(
    SEMSE_AGENT_RUN_QUEUE,
    async (job) => {
      if (config.agentType && job.data.agentType !== config.agentType) {
        logger.info({ runId: job.data.runId, agentType: job.data.agentType }, "skipping job for different agent type");
        return { skipped: true };
      }

      return processJobWithLogging({
        job,
        queue: SEMSE_AGENT_RUN_QUEUE,
        data: { runId: job.data.runId, agentType: job.data.agentType, tenantId: job.data.tenantId },
        handler: () => processQueuedRun(job.data)
      });
    },
    {
      connection,
      concurrency: 2
    }
  );

  worker.on("completed", (job) => {
    logger.info({ runId: job?.data?.runId, agentType: job?.name }, "queue job completed");
  });

  worker.on("failed", (job, error) => {
    logger.error({ runId: job?.data?.runId, agentType: job?.name, error }, "queue job failed");
  });

  const developerRuntimeWorker = new Worker(
    SEMSE_DEVELOPER_RUNTIME_QUEUE,
    async (job) => processJobWithLogging({
      job,
      queue: SEMSE_DEVELOPER_RUNTIME_QUEUE,
      data: { sessionId: job.data.sessionId, missionId: job.data.missionId },
      handler: () => processDeveloperRuntimeQueueJob(job.data)
    }),
    {
      connection,
      concurrency: 1
    }
  );

  developerRuntimeWorker.on("completed", (job) => {
    logger.info({ sessionId: job?.data?.sessionId }, "developer runtime job completed");
  });

  developerRuntimeWorker.on("failed", (job, error) => {
    logger.error({ sessionId: job?.data?.sessionId, error }, "developer runtime job failed");
  });

  const domainEventWorker = env.SEMSE_EVENT_CONSUMERS_ENABLED === "true"
    ? new Worker(
        SEMSE_DOMAIN_EVENT_QUEUE,
        async (job) => processJobWithLogging({
          job,
          queue: SEMSE_DOMAIN_EVENT_QUEUE,
          data: { eventId: job.data.eventId },
          handler: () => processDomainEventQueueJob({
            jobData: job.data,
            workerId: config.workerId,
            postJson,
          }),
        }),
        {
          connection,
          concurrency: 2,
        },
      )
    : null;

  if (domainEventWorker) {
    domainEventWorker.on("completed", (job, result) => {
      logger.info(
        { eventId: job?.data?.eventId, status: result?.status },
        "domain event consumer job completed",
      );
    });
    domainEventWorker.on("failed", (job, error) => {
      logger.error(
        { eventId: job?.data?.eventId, error: describeError(error) },
        "domain event consumer job failed",
      );
    });
    domainEventWorker.on("error", (error) => {
      logger.error({ error: describeError(error) }, "domain event worker error");
    });
    logger.info(
      { queue: SEMSE_DOMAIN_EVENT_QUEUE, concurrency: 2 },
      "domain event consumer worker enabled",
    );
  } else {
    logger.info("domain event consumer worker disabled by kill switch");
  }

  reclaimTimer = setInterval(() => {
    void reclaimStaleRuns();
  }, config.reclaimIntervalMs);

  // Sweep expired reservations and reopen jobs — runs every 60s, best-effort
  void sweepExpiredReservations();
  reservationSweepTimer = setInterval(() => {
    void sweepExpiredReservations();
  }, RESERVATION_SWEEP_INTERVAL_MS);

  if (process.env.LIVE_SESSION_SWEEP_ENABLED === "true") {
    logger.info("live session sweep enabled");
    void sweepExpiredLiveSessions();
    liveSessionSweepTimer = setInterval(() => {
      void sweepExpiredLiveSessions();
    }, LIVE_SESSION_SWEEP_INTERVAL_MS);
  }

  // PR-5 (docs/specs/core/knowledge-contributor-transcript-observation.spec.md):
  // drives KnowledgeExtraction rows PENDING -> PROCESSING -> COMPLETED/FAILED.
  // No ASR provider is wired up yet (see transcription-provider.ts), so every
  // row this sweeps ends FAILED with an honest reason today — that's expected,
  // not a bug; see the spec's §2/§11 for why the worker still ships now.
  if (process.env.CONTRIBUTOR_EXTRACTION_SWEEP_ENABLED === "true") {
    logger.info("contributor extraction sweep enabled");
    void sweepPendingContributorExtractions();
    contributorExtractionSweepTimer = setInterval(() => {
      void sweepPendingContributorExtractions();
    }, CONTRIBUTOR_EXTRACTION_SWEEP_INTERVAL_MS);
  }

  // Skill curator — checks every 6h, actually runs at most once per 7 days
  void runCuratorSafe();
  curatorTimer = setInterval(() => { void runCuratorSafe(); }, CURATOR_CHECK_INTERVAL_MS);

  // Product Intelligence retention (PI-03.2) — diario, solo con el kill switch activo.
  if (process.env.PRODUCT_INTELLIGENCE_ENABLED === "true") {
    void runProductIntelligenceRetentionSafe();
    piRetentionTimer = setInterval(() => { void runProductIntelligenceRetentionSafe(); }, PI_RETENTION_INTERVAL_MS);
    // PI-07/08 — engines de fricción/anomalía cada 6h.
    void runProductIntelligenceEnginesSafe();
    piEnginesTimer = setInterval(() => { void runProductIntelligenceEnginesSafe(); }, PI_ENGINES_INTERVAL_MS);
  }

  // m2.1-lien-rights — chequeo de deadlines de lien cada hora, solo con el
  // kill switch activo. Transiciona LienCalendar.status y genera notices
  // automáticos al llegar a ALERTED_3D; el push/email al PRO sigue sin
  // implementar (ver TODO en lien-alerts.scheduler.ts) — esto solo reemplaza
  // el trigger manual por uno automático para la parte que sí funciona hoy.
  if (process.env.LIEN_ALERTS_ENABLED === "true") {
    void runLienDeadlineCheckSafe();
    lienDeadlineTimer = setInterval(() => { void runLienDeadlineCheckSafe(); }, LIEN_DEADLINE_CHECK_INTERVAL_MS);
  }

  // ADR-041 slice 2b — comprobacion de RELEASE PENDING estancados cada ~15 min,
  // solo con el kill switch activo (apagado por defecto). SOLO LECTURA sobre
  // dinero: la API detecta, alerta y audita; jamas cambia estados ni reintenta
  // pagos. La resolucion es humana (docs/runbooks/ESCROW_RELEASE_RECONCILIATION.md).
  if (process.env.PAYMENTS_RECONCILE_ENABLED === "true") {
    void runPaymentsReconcileSafe();
    paymentsReconcileTimer = setInterval(() => { void runPaymentsReconcileSafe(); }, PAYMENTS_RECONCILE_INTERVAL_MS);
  }

  // owner-email-confirmation — envía el correo semanal del dueño y sus recordatorios cuando
  // les toca. Kill switch propio (apagado por defecto) además del flag de la API
  // SEMSE_OWNER_EMAIL_APPROVAL_ENABLED: con cualquiera de los dos apagado no sale ningún correo.
  // Varias instancias no duplican correos: la API exige la versión leída de cada ciclo.
  if (process.env.OWNER_REVIEW_SENDS_ENABLED === "true") {
    void runOwnerReviewSendsSafe();
    ownerReviewSendsTimer = setInterval(() => { void runOwnerReviewSendsSafe(); }, OWNER_REVIEW_SENDS_INTERVAL_MS);
  }

  // m2.3-weather Bloque 2.3.A — chequeo de clima cada hora para proyectos
  // IN_PROGRESS con coordenadas, solo con el kill switch activo. Push
  // notifications, auto-halt y change orders (Bloques 2.3.B/2.3.C) no están
  // implementados — esto solo crea/actualiza WeatherAlert.
  if (process.env.WEATHER_CHECK_ENABLED === "true") {
    void runWeatherCheckSafe();
    weatherCheckTimer = setInterval(() => { void runWeatherCheckSafe(); }, WEATHER_CHECK_INTERVAL_MS);
  }

  // SPEC-AUT-001 — permanent loops (kill switch: AUTONOMY_LOOPS_ENABLED)
  let permanentLoopsHandle = null;
  try {
    permanentLoopsHandle = await setupPermanentLoops({
      connection,
      logger,
      requestJson,
      postJson,
      repoRoot: process.env.SEMSE_REPO_ROOT ?? resolve(workerDir, "..", "..", "..")
    });
  } catch (error) {
    logger.warn({ error: error instanceof Error ? error.message : String(error) },
      "permanent loops scheduler failed to start (non-fatal)");
  }

  while (!shouldStop) {
    await sleep(250);
  }

  if (reclaimTimer) clearInterval(reclaimTimer);
  if (reservationSweepTimer) clearInterval(reservationSweepTimer);
  if (liveSessionSweepTimer) clearInterval(liveSessionSweepTimer);
  if (contributorExtractionSweepTimer) clearInterval(contributorExtractionSweepTimer);
  if (curatorTimer) clearInterval(curatorTimer);
  if (piRetentionTimer) clearInterval(piRetentionTimer);
  if (piEnginesTimer) clearInterval(piEnginesTimer);
  if (lienDeadlineTimer) clearInterval(lienDeadlineTimer);
  if (weatherCheckTimer) clearInterval(weatherCheckTimer);
  if (ownerReviewSendsTimer) clearInterval(ownerReviewSendsTimer);
  if (paymentsReconcileTimer) clearInterval(paymentsReconcileTimer);

  await worker.close();
  await developerRuntimeWorker.close();
  if (domainEventWorker) await domainEventWorker.close();
  if (permanentLoopsHandle) await permanentLoopsHandle.close();
  await releaseLock();
  await connection.quit();
  logger.info("worker stopped");
}

async function processDeveloperRuntimeQueueJob(queueRun) {
  logger.info({ sessionId: queueRun.sessionId, missionId: queueRun.missionId }, "processing developer runtime job");
  return executeDeveloperRuntimeJob({
    queueRun,
    requestJson,
    postJson,
    logger,
    workerId: config.workerId,
  });
}

async function processQueuedRun(queueRun) {
  const claimed = await claimRunForQueueItem(queueRun);
  if (!claimed) {
    logger.info({ runId: queueRun.runId, tenantId: queueRun.tenantId }, "queue item was not claimable");
    return { skipped: true };
  }
  // The capability token must not be forwarded into agents, tools, LLMs or logs.
  const { claimToken, ...run } = claimed;
  if (typeof claimToken !== "string" || claimToken.length < 32) {
    throw new Error("claim response did not contain a worker capability token");
  }

  logger.info({
    runId: run.id,
    agentType: run.agentType,
    queueTenantId: queueRun.tenantId,
    runTenantId: run.tenantId ?? null
  }, "processing queue job");

  await sleep(START_STABILIZATION_DELAY_MS);
  const started = await startRunWithRetry(run, queueRun, claimToken);
  const expectedAttempts = started?.attempts;
  if (!Number.isInteger(expectedAttempts) || started?.workerId !== config.workerId) {
    throw new Error("agent run start did not grant a fenced worker attempt");
  }

  let heartbeatTimer;
  try {
    heartbeatTimer = setInterval(() => {
      void heartbeatRun(run.id, run.tenantId ?? queueRun.tenantId, expectedAttempts, claimToken).catch((error) => {
        if (isNonFatalHeartbeatError(error)) {
          logger.debug({ runId: run.id }, "ignoring late heartbeat after terminal run state");
          return;
        }

        logger.warn({ runId: run.id, error }, "heartbeat failed");
      });
    }, config.heartbeatIntervalMs);

    const runTenantId = run.tenantId ?? queueRun.tenantId;
    if (isRestrictedTenant(runTenantId)) {
      logger.warn({ runId: run.id, tenantId: runTenantId }, "agent run denied by tenant capability policy");
      await failRun(run.id, TENANT_CAPABILITY_DENY_REASON, runTenantId, expectedAttempts, claimToken);
      return { failed: true, denied: true };
    }

    if (shouldFail()) {
      await failRun(run.id, "simulated worker failure", run.tenantId ?? queueRun.tenantId, expectedAttempts, claimToken);
      return { failed: true };
    }

    const claimedJobContext = await loadClaimedJobContext({
      requestJson,
      run,
      claimToken,
      workerId: config.workerId,
      expectedAttempts,
      tenantId: run.tenantId ?? queueRun.tenantId,
    });
    const executableRun = claimedJobContext
      ? { ...run, claimedJobContext }
      : run;

    const result = shouldUseSpecializedWorkerHandler(executableRun.agentType)
      ? await executeSpecializedWorkerRun({
          run: executableRun,
          workerId: config.workerId,
          requestJson,
          logger,
          tenantId: executableRun.tenantId ?? queueRun.tenantId,
        })
      : executeGovernedAgentRun({
          agentType: executableRun.agentType,
          runId: executableRun.id,
          correlationId: executableRun.correlationId,
          payload: executableRun.input ?? {},
          environment: "worker"
        });

    await completeRun(run.id, {
      summary: result.summary,
      ...(result.result ? { result: result.result } : {}),
      ...(result.payload ? result.payload : {}),
      ...(result.actionType ? { actionType: result.actionType } : {}),
      ...(typeof result.confidence === "number" ? { confidence: result.confidence } : {}),
      ...(typeof result.requiresHumanReview === "boolean" ? { requiresHumanReview: result.requiresHumanReview } : {}),
      processedAt: new Date().toISOString(),
      workerId: config.workerId
    }, run.tenantId ?? queueRun.tenantId, expectedAttempts, claimToken);

    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error({
      runId: run.id,
      agentType: run.agentType,
      queueTenantId: queueRun.tenantId,
      runTenantId: run.tenantId ?? null,
      error: message
    }, "queue job execution failed before terminal update");
    await failRun(run.id, message, run.tenantId ?? queueRun.tenantId, expectedAttempts, claimToken);
    throw error;
  } finally {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
    }
  }
}

function shouldFail() {
  return config.failRate > 0 && Math.random() < config.failRate;
}

async function runProductIntelligenceEnginesSafe() {
  try {
    const response = await postJson("/v1/product-intelligence/engines/run", {});
    logger.info(response?.data ?? {}, "product intelligence engines complete");
  } catch (err) {
    logger.warn({ error: err instanceof Error ? err.message : String(err) },
      "product intelligence engines failed (non-fatal)");
  }
}

async function runProductIntelligenceRetentionSafe() {
  try {
    const response = await postJson("/v1/product-intelligence/retention/run", {});
    logger.info(response?.data ?? {}, "product intelligence retention complete");
  } catch (err) {
    logger.warn({ error: err instanceof Error ? err.message : String(err) },
      "product intelligence retention failed (non-fatal)");
  }
}

async function runLienDeadlineCheckSafe() {
  try {
    const response = await postJson("/v1/admin/liens/check-deadlines", {});
    logger.info(response?.data ?? {}, "lien deadline check complete");
  } catch (err) {
    logger.warn({ error: err instanceof Error ? err.message : String(err) },
      "lien deadline check failed (non-fatal)");
  }
}

async function runPaymentsReconcileSafe() {
  try {
    const response = await postJson("/v1/admin/payments/release-reconcile/check", {});
    const data = response?.data ?? {};
    if ((data.total ?? 0) > 0) {
      // Hay RELEASE PENDING estancados: nivel warn para que lo recoja la alerta de logs.
      logger.warn({ total: data.total, counts: data.counts, alerted: data.alerted, suppressed: data.suppressed },
        "escrow release reconcile: stale PENDING releases need human review");
    } else {
      logger.info({ total: 0 }, "escrow release reconcile: no stale PENDING releases");
    }
  } catch (err) {
    logger.warn({ error: err instanceof Error ? err.message : String(err) },
      "escrow release reconcile check failed (non-fatal)");
  }
}

async function runOwnerReviewSendsSafe() {
  try {
    const response = await postJson("/v1/admin/owner-review/run-due", {});
    const data = response?.data ?? {};
    if ((data.skipped ?? 0) > 0) {
      logger.warn({ attempted: data.attempted, delivered: data.delivered, skipped: data.skipped },
        "owner review sends: some due cycles were skipped");
    } else {
      logger.info({ attempted: data.attempted ?? 0, delivered: data.delivered ?? 0 }, "owner review sends complete");
    }
  } catch (err) {
    logger.warn({ error: err instanceof Error ? err.message : String(err) },
      "owner review sends failed (non-fatal)");
  }
}

async function runWeatherCheckSafe() {
  try {
    const response = await postJson("/v1/admin/weather/check", {});
    logger.info(response?.data ?? {}, "weather check complete");
  } catch (err) {
    logger.warn({ error: err instanceof Error ? err.message : String(err) },
      "weather check failed (non-fatal)");
  }
}

async function runCuratorSafe() {
  try {
    // Phase 1: LLM-based skill file review (filesystem skills)
    const result = await runCurator({ onProgress: (msg) => logger.info({ msg }, "curator") });
    if (!result.skipped) {
      logger.info({ reportDir: result.reportDir }, "curator run completed");

      // Phase 2: DB-level memory cleanup — archive stale AgentMemory + WorkspaceMemoryEntry
      try {
        const curate = await postJson("/v1/knowledge/curate", {});
        const { agentMemoriesArchived, workspaceMemoriesArchived, durationMs } = curate?.data ?? {};
        logger.info({ agentMemoriesArchived, workspaceMemoriesArchived, durationMs }, "db memory curation complete");
      } catch (dbErr) {
        logger.warn({ error: dbErr instanceof Error ? dbErr.message : String(dbErr) }, "db curation failed (non-fatal)");
      }
    }
  } catch (err) {
    logger.warn({ error: err instanceof Error ? err.message : String(err) }, "curator run failed (non-fatal)");
  }
}

async function sweepExpiredReservations() {
  try {
    const response = await postJson("/v1/reservations/sweep-expired", { maxItems: 50 });
    const { expiredCount, jobsReopened } = response?.data ?? {};
    if (expiredCount > 0) {
      logger.info({ expiredCount, jobsReopened }, "swept expired reservations");
    }
  } catch (error) {
    logger.warn({ error: describeError(error) }, "reservation sweep failed — will retry next interval");
  }
}

async function sweepExpiredLiveSessions() {
  try {
    const response = await postJson("/v1/prometeo/live-sessions/sweep-expired", { maxItems: 100 });
    const closed = response?.data?.closed ?? 0;
    if (closed > 0) logger.info({ closed }, "swept expired live sessions");
  } catch (error) {
    logger.warn({ error: describeError(error) }, "live session sweep failed -- will retry next interval");
  }
}

async function sweepPendingContributorExtractions() {
  try {
    const response = await postJson("/v1/contributor-program/admin/extractions/process-pending", { maxItems: 20 });
    const { processed, completed, failed } = response?.data ?? {};
    if (processed > 0) {
      logger.info({ processed, completed, failed }, "swept pending contributor-program extractions");
    }
  } catch (error) {
    logger.warn({ error: describeError(error) }, "contributor extraction sweep failed — will retry next interval");
  }
}

async function reclaimStaleRuns() {
  try {
    const response = await postJson("/v1/agents/runs/reclaim-stale", {
      staleAfterMs: config.staleAfterMs,
      maxItems: 20
    });
    const reclaimedCount = response?.data?.reclaimedCount ?? 0;
    if (reclaimedCount > 0) {
      logger.warn({ reclaimedCount }, "reclaimed stale runs");
    }
  } catch (error) {
    logger.warn({ error: describeError(error) }, "stale reclaim call failed");
  }
}

async function claimRunForQueueItem(queueRun) {
  const response = await postJson("/v1/agents/runs/claim", {
    runId: queueRun.runId,
    agentType: queueRun.agentType,
    workerId: config.workerId
  }, { tenantId: queueRun.tenantId });
  return response?.data ?? null;
}

async function startRunWithRetry(run, queueRun, claimToken) {
  const tenantId = run.tenantId ?? queueRun.tenantId;
  for (let attempt = 0; attempt <= START_RUN_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await startRun(run.id, tenantId, run.attempts, claimToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const isRetryableNotFound = message.includes("/start") && message.includes("HTTP 404");
      if (!isRetryableNotFound || attempt === START_RUN_RETRY_DELAYS_MS.length) throw error;
      const delayMs = START_RUN_RETRY_DELAYS_MS[attempt];
      logger.warn({ runId: run.id, tenantId, attempt: attempt + 1, delayMs }, "run start returned 404");
      await sleep(delayMs);
      // Never refresh the private claim using GET /worker.
    }
  }
}

async function startRun(runId, tenantId, expectedAttempts, claimToken) {
  const response = await postJson("/v1/agents/runs/" + runId + "/start", {
    workerId: config.workerId, expectedAttempts, claimToken
  }, { tenantId });
  return response?.data;
}
async function heartbeatRun(runId, tenantId, expectedAttempts, claimToken) {
  await postJson("/v1/agents/runs/" + runId + "/heartbeat", {
    workerId: config.workerId, expectedAttempts, claimToken
  }, { tenantId });
}
async function completeRun(runId, output, tenantId, expectedAttempts, claimToken) {
  await postJson("/v1/agents/runs/" + runId + "/complete", {
    output, workerId: config.workerId, expectedAttempts, claimToken
  }, { tenantId });
}
async function failRun(runId, errorMessage, tenantId, expectedAttempts, claimToken) {
  await postJson("/v1/agents/runs/" + runId + "/fail", {
    error: errorMessage, workerId: config.workerId, expectedAttempts, claimToken
  }, { tenantId });
}

function buildHeaders() {
  return buildHeadersForTenant(config.tenantId);
}

function buildHeadersForTenant(tenantId) {
  const traceId = getCurrentTraceId();
  const headers = {
    "content-type": "application/json",
    ...(traceId ? { [SEMSE_TRACE_HEADER_NAME]: traceId } : {}),
    ...buildIdentityHeaders({
      userId: config.userId,
      tenantId,
      orgId: config.orgId,
      roles: parseRoleList(config.roles)
    })
  };

  if (authState.accessToken) {
    headers.authorization = `Bearer ${authState.accessToken}`;
  }

  return headers;
}

async function postJson(path, body, options = {}) {
  return requestJson(path, {
    method: "POST",
    body: JSON.stringify(body)
  }, options);
}

main().catch((error) => {
  logFatal("main() rejected", error instanceof Error ? error : new Error(String(error)));
  process.exit(1);
});

function isNonFatalHeartbeatError(error) {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.message.includes("/heartbeat") && error.message.includes("HTTP 409");
}

async function requestJson(path, init, options = {}) {
  const response = await fetch(`${config.apiBaseUrl}${path}`, {
    ...init,
    headers: options.tenantId ? buildHeadersForTenant(options.tenantId) : buildHeaders()
  });

  const payload = await response.json();
  if (response.status === 404 && options.allow404) {
    return null;
  }
  if (response.status === 401 && env.AUTH_SECRET) {
    await refreshAuthSession();
    const retryResponse = await fetch(`${config.apiBaseUrl}${path}`, {
      ...init,
      headers: options.tenantId ? buildHeadersForTenant(options.tenantId) : buildHeaders()
    });
    const retryPayload = await retryResponse.json();
    if (retryResponse.status === 404 && options.allow404) {
      return null;
    }
    if (!retryResponse.ok) {
      const retryMessage = retryPayload?.error?.message ?? retryPayload;
      throw new Error(`HTTP ${retryResponse.status} ${path}: ${JSON.stringify(retryMessage)}`);
    }
    return retryPayload;
  }

  if (!response.ok) {
    const message = payload?.error?.message ?? payload;
    throw new Error(`HTTP ${response.status} ${path}: ${JSON.stringify(message)}`);
  }

  return payload;
}

async function ensureAuthSession() {
  if (!env.AUTH_SECRET || authState.accessToken) {
    return;
  }

  if (!config.bootstrapToken && process.env.NODE_ENV === "production") {
    throw new Error("SEMSE_BOOTSTRAP_TOKEN is required in production");
  }

  console.log(JSON.stringify({
    level: "info", service: "semse-worker", label: "auth/token:request",
    url: `${config.apiBaseUrl}/v1/auth/token`, timestamp: new Date().toISOString(),
    bootstrapTokenSet: !!config.bootstrapToken,
  }));

  let response;
  try {
    response = await fetch(`${config.apiBaseUrl}/v1/auth/token`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(config.bootstrapToken ? { [SEMSE_BOOTSTRAP_HEADER_NAME]: config.bootstrapToken } : {})
      },
      body: JSON.stringify({
        userId: config.userId,
        tenantId: config.tenantId,
        orgId: config.orgId,
        roles: parseRoleList(config.roles),
        ttlSeconds: 3600
      })
    });
  } catch (networkErr) {
    // API unreachable (ConnectTimeoutError, ECONNREFUSED, etc.)
    // Log and continue without JWT — worker will use identity headers only
    console.error(JSON.stringify({
      level: "warn", service: "semse-worker", label: "auth/token:network-error",
      error: networkErr?.message ?? String(networkErr),
      cause: networkErr?.cause?.code ?? null,
      apiBaseUrl: config.apiBaseUrl,
      timestamp: new Date().toISOString(),
      note: "Worker will start without JWT auth. Identity-header calls are only accepted by the API in local dev (SEMSE_ALLOW_HEADER_IDENTITY=true, NODE_ENV development/test, no AUTH_SECRET).",
    }));
    return;
  }

  const payload = await response.json();
  if (!response.ok) {
    const message = payload?.error?.message ?? payload;
    console.error(JSON.stringify({
      level: "fatal", service: "semse-worker", label: "auth/token:failed",
      status: response.status, responseBody: JSON.stringify(payload).slice(0, 500),
      timestamp: new Date().toISOString(),
    }));
    throw new Error(`HTTP ${response.status} /v1/auth/token: ${JSON.stringify(message)}`);
  }

  authState = {
    accessToken: payload.data.accessToken,
    refreshToken: payload.data.refreshToken
  };
}

async function refreshAuthSession() {
  if (!env.AUTH_SECRET) {
    return;
  }

  if (!authState.refreshToken) {
    authState = { accessToken: null, refreshToken: null };
    await ensureAuthSession();
    return;
  }

  const response = await fetch(`${config.apiBaseUrl}/v1/auth/refresh`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({
      refreshToken: authState.refreshToken
    })
  });

  const payload = await response.json();
  if (!response.ok) {
    authState = { accessToken: null, refreshToken: null };
    await ensureAuthSession();
    return;
  }

  authState = {
    accessToken: payload.data.accessToken,
    refreshToken: payload.data.refreshToken
  };
}
