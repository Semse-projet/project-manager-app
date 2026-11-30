# Mission Control 2.0 — operator runbook

Spec authority: `docs/specs/operations/mission-control-2.spec.md`.

Mission Control is a governed control plane over existing domain authorities.
It does not mutate Railway, release payments, approve Evidence, execute shell,
or accept arbitrary runbook instructions.

## Preconditions

- authenticated `OPS_ADMIN`;
- `ops:dashboard:read` for exceptions/runbooks;
- `ops:dashboard:write` for actions;
- `domain-events:replay` also applies inside the replay adapter;
- `SEMSE_MISSION_CONTROL_V2_ENABLED=false`;
- `SEMSE_MISSION_CONTROL_V2_CANARY_TENANT_IDS=tenant_default` for the first
  production canary.

Every mutation requires a 10–500 character reason, an approved runbook,
idempotency key, target owned by the session tenant, and a durable receipt.

### Read-only preflight

`isMissionControlV2Enabled` uses **global flag OR exact tenant allowlist**.
An unset/false global flag does not disable an allowlisted tenant. Setting the
global flag to true enables every tenant; it is not the canary prerequisite.

With `SEMSE_API_URL` set to the intended API origin and an existing OPS_ADMIN
access token provided securely through `SEMSE_OPS_ACCESS_TOKEN`, run:

```sh
node scripts/mission-control-preflight.mjs
```

The script only calls GET health, auth/me, runbooks and exceptions. It requires
the authenticated tenant to be `tenant_default`, rejects degraded sources,
blocks redirects and uses HTTPS except for local loopback. Output omits tokens
and operational payloads. Exit codes: 0 = read preflight passed, 1 = check
failed, 2 = missing/invalid configuration. A 404 may indicate disabled F4 or a
missing route; investigate authenticated configuration before changing flags.

`canaryVerified` remains false even on success: this does not prove action
idempotency, cross-tenant isolation, SSE, migrations, deployment SHA or SLOs.
Follow the complete production canary below for those gates. Supply credentials
through the local environment; do not paste them into reports or command lines.

## signal-triage-v1

Targets: `OperationalSignal` and its normalized exception.

Allowed actions: `ACKNOWLEDGE`, `RESOLVE`, `DISMISS`, `ESCALATE`.

1. Open the owning workspace and inspect the live condition.
2. Acknowledge only after assigning an operator.
3. Resolve only after evidence shows the underlying condition converged.
4. Dismiss only when the signal is irrelevant or duplicated; explain why.
5. Escalate when domain coordination is required.

Rollback: status mutations are auditable but not blindly reversed. Recreate a
new signal through its owning detector if the underlying condition remains.

## agent-run-recovery-v1

Target: tenant-owned `AgentRun`.

Allowed actions: `RETRY`, `REQUEUE`, `ESCALATE`.

1. Confirm the run is `FAILED`/`CANCELLED` or dead-lettered.
2. Use dry-run first.
3. Use `RETRY` for a recoverable non-dead-lettered run.
4. Use `REQUEUE` for a dead-lettered run or when a fresh queue generation is
   required.
5. Verify the receipt and AgentRun state before repeating.

The adapter filters both `id` and `tenantId`. A foreign or missing run returns
404 and still leaves a failed receipt.

## event-delivery-recovery-v1

Target: tenant-owned `DomainOutboxEvent`.

Allowed actions: `REPLAY`, `ESCALATE`.

1. Inspect event and consumer delivery state.
2. Replay only a terminal failed/dead-letter state.
3. Set `options.consumerName` only for a specific failed consumer.
4. Use dry-run before the real replay.
5. Confirm `replayCount`, audit reference and worker processing.

The original envelope is never edited.

## permanent-loop-control-v1

Target: an ID declared by `@semse/autonomy`.

Allowed actions: `PAUSE`, `RESUME`, `ESCALATE`.

Permanent loops are platform-scoped. Unknown loop IDs return 404. Always run a
dry-run first and verify loop state after the action.

Rollback: `PAUSE` and `RESUME` compensate one another through a new receipt.

## incident-coordination-v1

Target: normalized `MissionControlException`.

Allowed actions: `ESCALATE`, and `RESOLVE` for a tenant-owned incident.

Escalation creates or reuses a durable, tenant-scoped
`MissionControlIncident`. Resolution closes only the coordination incident; it
does not claim that the underlying domain condition was fixed.

## service-health-diagnosis-v1

Target: normalized health, Observer or worker-queue exception.

Allowed action: `ESCALATE`.

Mission Control exposes health and a deep link only. Railway remains the
deployment authority.

## Idempotency and receipts

- Unique key: `(tenantId, idempotencyKey)`.
- Same key and same intent returns the original terminal receipt.
- Same key and different intent returns
  `MISSION_CONTROL_IDEMPOTENCY_CONFLICT` (409).
- A live lease returns `MISSION_CONTROL_ACTION_IN_PROGRESS` (409).
- An expired `RUNNING` lease can be reclaimed once and increments `attempts`.
- Terminal states: `SUCCEEDED`, `FAILED`, `NO_OP`.
- A dry-run is a durable `NO_OP` receipt with `dryRun=true`.

## Production canary

1. Confirm API/Web health separately from feature activation.
2. Confirm flags are default-off with an exact `tenant_default` allowlist.
3. As `OPS_ADMIN`, list runbooks and exceptions.
4. Verify an authenticated foreign-tenant target returns 404 without details.
5. Dry-run one available action from each high-impact adapter.
6. On an identified synthetic OperationalSignal, execute acknowledge with a
   new key, repeat the same key, then resolve with a second key.
7. Escalate one synthetic exception, repeat its key, and resolve the incident.
8. Confirm receipts, AuditLog, tenant SSE, no global tenant payload, and no
   duplicate domain effect.
9. Review 5xx, failed receipts, duplicate/no-op and stale leases.

## Rollback

1. Set `SEMSE_MISSION_CONTROL_V2_CANARY_TENANT_IDS` empty.
2. Keep `SEMSE_MISSION_CONTROL_V2_ENABLED=false`.
3. Confirm new endpoints return the disabled response for the former canary.
4. Preserve the additive table and incident columns for audit.
5. Revert application code only if required; use a forward-fix for schema.

Immediate rollback signals: any cross-tenant disclosure, duplicated effect,
successful receipt without the expected domain result, unapproved adapter, or
material 5xx increase.
