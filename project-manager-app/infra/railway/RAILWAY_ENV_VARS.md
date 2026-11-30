# Railway Environment Variables Configuration

This guide documents all required environment variables for SEMSE services on Railway.

## Critical Security Rules

1. **NEVER commit .env files with real secrets** — Use `.env.example` templates only
2. **Set all secrets as Railway Service Variables** (via Railway console at runtime)
3. **DO NOT embed secrets in Build Variables** — they would be baked into Docker images
4. **Use private Railway URLs** (`*.railway.internal`) for inter-service communication (faster, no public internet)

## Service Variables by Application

### API Service (`semse-api`)

These must be set in Railway console as Service Variables (not build args):

| Variable | Type | Required | Source | Notes |
|----------|------|----------|--------|-------|
| `DATABASE_URL` | string | ✓ | Railway Postgres plugin | PostgreSQL connection string |
| `REDIS_URL` | string | ✓ | Railway Redis plugin | Redis connection string |
| `AUTH_SECRET` | string | ✓ | Generated | `openssl rand -hex 32` — min 32 chars |
| `SEMSE_BOOTSTRAP_TOKEN` | string | ✓ | Generated | Used by worker and internal services |
| `ANTHROPIC_API_KEY` | string | optional | User secret | For LLM fallback (tool calling, premium models) |
| `OPENAI_API_KEY` | string | optional | User secret | For LLM fallback |
| `NODE_ENV` | string | ✓ | Value: `production` | |
| `PORT` | number | ✓ | Value: `4000` | Listening port inside container |
| `HOST` | string | ✓ | Value: `0.0.0.0` | Accept connections on all interfaces |
| `SEMSE_API_BASE_URL` | string | ✓ | Value: `https://semse-api-xxxx.railway.app` | External public URL for clients |
| `CORS_ORIGINS` | string | ✓ | Value: `https://semse-web-xxxx.railway.app` | Comma-separated allowed origins |
| `ENABLE_LLM_ROUTER` | string | ✓ | Value: `true` | Route requests to best LLM provider |
| `LLM_NATIVE_PROVIDER` | string | ✓ | Value: `ollama` | Prefer local Ollama for cost/latency |
| `LLM_DEFAULT_PROVIDER` | string | ✓ | Value: `ollama` | Default provider for all requests |
| `OLLAMA_BASE_URL` | string | ✓ | Value: `http://ollama.railway.internal:11434` | Internal Railway address (no auth) |
| `OLLAMA_MODEL` | string | ✓ | Value: `qwen2.5:3b` | Model size: 0.5b (fast), 3b (balanced), 7b (quality) |
| `OLLAMA_TIMEOUT_MS` | number | ✓ | Value: `120000` | CPU-based Railway: 120s | GPU: 30s |
| `STORAGE_PROVIDER` | string | ✓ | Value: `s3` | Use S3 instead of local filesystem |
| `AWS_S3_BUCKET` | string | optional | User secret | S3 bucket for file storage |
| `AWS_ACCESS_KEY_ID` | string | optional | User secret | S3 credentials |
| `AWS_SECRET_ACCESS_KEY` | string | optional | User secret | S3 credentials |
| `PAYMENT_PROVIDER` | enum | optional | Value: `mock` or `stripe` | Default provider for escrow deposit/release/refund when request body omits `provider` |
| `STRIPE_SECRET_KEY` | string | required for Stripe | Stripe Dashboard | Runtime secret only; enables the Stripe provider. Debe ser la clave **secreta `sk_…` o restringida `rk_…`**, NO el ID de la API key (`mk_…`) ni la clave publicable (`pk_…`): `GET /v1/payments/provider-readiness` marca la rail Stripe como no lista y avisa (sin mostrar la clave) si la forma no es válida. |
| `STRIPE_WEBHOOK_SECRET` | string | required for Stripe production webhooks | Stripe Dashboard webhook endpoint | Required in EVERY environment that receives Stripe webhooks (production, staging, previews). Without it `POST /v1/payments/webhook` returns 503 (fail-closed). For local, non-production testing only, `STRIPE_WEBHOOK_ALLOW_UNSIGNED=true` skips verification; it is ignored in production. |
| `PAYMENTS_RELEASE_COMMAND` | `on` | optional (default off) | — | ADR-041 slice 2: usa el comando único de release en el camino manual/agente. **No activar** hasta que exista el reconciliador (2b) y los tests de PENDING estancado: un release PENDING/unknown bloquea reintentos del milestone hasta reconciliarse. |
| `PAYMENTS_RECONCILE_ENABLED` | `true` | optional (default off) — **worker** | — | ADR-041 2b: activa el job (cada ~15 min) que detecta RELEASE PENDING estancados, alerta y audita. Solo lectura sobre dinero; no reintenta ni cambia estados. |
| `MILESTONE_EVIDENCE_REVALIDATION` | `enforce`\|`shadow`\|`off` | optional (default `enforce`) | — | C18: toda evidencia `required` del hito debe estar `approved` al **aprobar** y dentro de la **transacción que reserva fondos**. `shadow` solo registra lo que bloquearía; `off` = rollback al comportamiento anterior. |
| `MILESTONE_ALLOW_SELF_APPROVAL` | `sandbox` | optional — **solo no-producción** | — | C18: permite que un mismo org (cliente == profesional asignado) apruebe su propio hito en demos. Ignorado con `NODE_ENV=production`; `OPS_ADMIN` siempre puede. |
| `SEMSE_STORAGE_WRITE_GATE_MODE` | `off`\|`staging`\|`production` | optional (default `off`) | — | `off` no consulta el gate. `production` solo en semse-API de SEMSEproject, después de aprovisionar la fila `OPEN`. Rollback: `off`. |
| `SEMSE_STORAGE_WRITE_GATE_PRODUCTION_CONTROL_MODE` | `off`\|`observe`\|`provision`\|`mutate` | optional (default `off`) | — | Sin valor, observe/provision/mutate productivos siguen cerrados. `mutate` es un opt-in aparte para drain/freeze/thaw y exige además `MODE=production` y `ops:storage-write-gate:production-mutate`. No ponerlo en el merge. Ver `docs/runbooks/FIELD_MEMORY_T008_PRODUCTION_FREEZE_WINDOW.md`. |
| `UPLOADS_SIGNED_GET_MODE` | `off`\|`shadow`\|`enforce` | optional (default `enforce` desde la auditoría A1, 2026-11-25; valores desconocidos = `enforce`) | — | C19: control de lectura de `GET /v1/uploads/files/*`. `shadow` sirve sin firma y registra `uploads_unsigned_read`; `enforce` exige URL firmada o sesión del tenant dueño. Requiere `UPLOADS_SIGNING_SECRET`. Rollback: `off`. |
| `UPLOADS_SIGNING_SECRET` / `UPLOADS_SIGNING_SECRET_PREVIOUS` | string ≥16 | **required** salvo `UPLOADS_SIGNED_GET_MODE=off` explícito: en producción la API no arranca sin él | secret generator | Secreto de firma (distinto de `AUTH_SECRET`); `_PREVIOUS` solo durante la rotación. |
| `UPLOADS_SIGNED_URL_TTL_SECONDS` / `UPLOADS_SIGNED_URL_TTL_VISION_SECONDS` / `UPLOADS_PUBLIC_KEY_PREFIXES` | int / int / csv | optional | — | TTL navegador (900) y vision (300), máx 3600; prefijos de clave públicos (default `public/`). |
| `AI_PRICING_CATALOG_MODE` | `off`\|`shadow`\|`on` | optional (default `off`; cualquier otro valor = `off`) | — | C39: `off` = comportamiento legado; `shadow` = guarda el costo legado y registra `ai_pricing_catalog_mismatch` contra el catálogo; `on` = SOLO catálogo (`AiModelPrice`), sin fallback a `AI_MODEL_PRICING_JSON`: sin precio vigente ⇒ costo NULL + `costBasis=unknown`. `shadow`/`on` son activaciones con orden del dueño; rollback = `off` (no se elimina el esquema). |
| `AI_MODEL_PRICING_JSON` | json (optional) | no | Operator-supplied, e.g. `{"claude-sonnet":{"inputPer1K":0.003,"outputPer1K":0.015}}` (USD per 1K tokens) | Enables `AiInteractionLog.estimatedCostUsd`. There is no built-in price list; without an entry for a model the cost stays null (C39). **Solo puente de migración**: se usa únicamente con `AI_PRICING_CATALOG_MODE=off|shadow`; con `on` se ignora (sin fallback silencioso). |
| `STRIPE_CONNECT_ACCOUNT_ID` | string | optional | Stripe Connect | Legacy fallback destination when a contractor-specific Connect account is unavailable |
| `PAYPAL_CLIENT_ID` | string | required for PayPal | PayPal Developer | Enables PayPal Orders and PayPal Payouts |
| `PAYPAL_CLIENT_SECRET` | string | required for PayPal | PayPal Developer | Runtime secret only |
| `PAYPAL_ENVIRONMENT` | enum | optional | `sandbox` or `live` | Defaults to sandbox unless set to `live` |
| `PAYPAL_BASE_URL` | string | optional | PayPal API | Override for custom environments |
| `ADYEN_API_KEY` | string | required for Adyen | Adyen Customer Area | Enables Adyen Checkout/Transfers |
| `ADYEN_MERCHANT_ACCOUNT` | string | required for Adyen funding/refunds | Adyen Customer Area | Merchant account used for Checkout payments |
| `ADYEN_SOURCE_BALANCE_ACCOUNT_ID` | string | required for Adyen payouts | Adyen Balance Platform | Source balance account for payouts/transfers |
| `ADYEN_DEFAULT_TARGET_BALANCE_ACCOUNT_ID` | string | optional | Adyen Balance Platform | Fallback target account until per-professional Adyen onboarding is modeled |
| `ADYEN_ENVIRONMENT` | enum | optional | `test` or `live` | Defaults to test unless set to `live` |

**Example .env for local testing** (never commit with real values):
```bash
DATABASE_URL="postgresql://user:pass@localhost:5432/semse_prod"
REDIS_URL="redis://127.0.0.1:6379"
AUTH_SECRET=$(openssl rand -hex 32)
SEMSE_BOOTSTRAP_TOKEN=$(openssl rand -hex 32)
NODE_ENV=production
PORT=4000
HOST=0.0.0.0
SEMSE_API_BASE_URL=https://semse-api-xxxx.railway.app
CORS_ORIGINS=https://semse-web-xxxx.railway.app
ENABLE_LLM_ROUTER=true
LLM_NATIVE_PROVIDER=ollama
LLM_DEFAULT_PROVIDER=ollama
OLLAMA_BASE_URL=http://ollama.railway.internal:11434
OLLAMA_MODEL=qwen2.5:3b
OLLAMA_TIMEOUT_MS=120000
STORAGE_PROVIDER=s3
PAYMENT_PROVIDER=mock
# PAYMENT_PROVIDER=stripe
# STRIPE_SECRET_KEY=sk_live_xxx
# STRIPE_WEBHOOK_SECRET=whsec_xxx
# PAYMENT_PROVIDER=paypal
# PAYPAL_CLIENT_ID=...
# PAYPAL_CLIENT_SECRET=...
# PAYMENT_PROVIDER=adyen
# ADYEN_API_KEY=...
# ADYEN_MERCHANT_ACCOUNT=...
# ADYEN_SOURCE_BALANCE_ACCOUNT_ID=...
```

### Payments Readiness Check

After changing payment variables, verify the runtime configuration without exposing secrets:

```bash
curl -H "Authorization: Bearer <token>" \
  https://semse-api-xxxx.railway.app/v1/payments/provider-readiness
```

Expected production Stripe posture:

```json
{
  "configuredDefaultProvider": "stripe",
  "availableProviders": ["mock", "stripe"],
  "stripe": {
    "secretConfigured": true,
    "webhookSecretConfigured": true,
    "ready": true
  },
  "mode": "live",
  "ready": true,
  "warnings": []
}
```

Zelle and Cash App are stored as professional payout instructions and remain
manual/audited rails unless SEMSE signs a bank or platform agreement that
exposes a supported payout API. Do not mark them as automatic in production
without that provider contract.

### Web Service (`semse-web`)

These must be set as Service Variables (NOT build args):

| Variable | Type | Required | Source | Notes |
|----------|------|----------|--------|-------|
| `AUTH_SECRET` | string | ✓ | Generated | `openssl rand -hex 32` — session middleware secret |
| `SEMSE_API_BASE_URL` | string | ✓ | Value: `http://semse-api.railway.internal:4000` | Internal URL (fast, private network) |
| `SEMSE_BOOTSTRAP_TOKEN` | string | ✓ | Generated | For auth middleware internal calls |
| `NODE_ENV` | string | ✓ | Value: `production` | |

**Build Args (baked into Docker image, can be public):**
```
NEXT_PUBLIC_SEMSE_RUNTIME_ENABLED=true
NEXT_PUBLIC_SEMSE_DEMO_LOGIN_ENABLED=false
```

These are set via Build Arguments in Railway console (not Service Variables).

### Worker Service (`semse-worker`)

| Variable | Type | Required | Source | Notes |
|----------|------|----------|--------|-------|
| `REDIS_URL` | string | ✓ | Railway Redis | Queue backend |
| `SEMSE_API_URL` | string | ✓ | Value: `http://semse-api.railway.internal:4000` | Private Railway URL |
| `SEMSE_BOOTSTRAP_TOKEN` | string | ✓ | Same as API | Authentication to API |
| `NODE_ENV` | string | ✓ | Value: `production` | |

### Ollama Service (`semse-ollama`)

| Variable | Type | Required | Source | Notes |
|----------|------|----------|--------|-------|
| `OLLAMA_MODEL` | string | ✓ | Value: `qwen2.5:3b` | Model to preload on startup |

## How to Configure in Railway Console

1. **Go to your Railway project** → select service (API, Web, Worker, Ollama)
2. **Click "Variables"** tab
3. **Add each variable:**
   - Paste from list above
   - Mark sensitive vars with the "secret" toggle (e.g., `AUTH_SECRET`, API keys)
   - Click "Deploy" to apply changes

### Private URLs Between Services

- **API ↔ Web:** Use `http://semse-api.railway.internal:4000`
- **API ↔ Worker:** Use `http://semse-api.railway.internal:4000`
- **Web → Ollama:** (Web doesn't talk to Ollama, API does)
- **API → Ollama:** Use `http://ollama.railway.internal:11434`

These internal addresses are:
- **Fast** (no public internet routing)
- **Secure** (only accessible within Railway private network)
- **Require no authentication** when on same project

## Build Configuration

`railway.json` specifies the build strategy:

```json
{
  "build": {
    "builder": "DOCKERFILE"
  }
}
```

- **Builder: DOCKERFILE** — Uses Dockerfile.api, Dockerfile.web, etc.
- Each service has its own Dockerfile with proper multi-stage builds
- Build arguments are baked into images (OK for non-sensitive values)
- Runtime service variables override environment at container start

## Health Checks & Observability

Each service includes health checks:

- **API:** `GET /health` on port 4000
- **Web:** Next.js built-in health checks
- **Worker:** Heartbeat to Redis
- **Ollama:** Health endpoint on port 11434

Failed health checks trigger automatic restart (see `railway.json` deploy policy).

## Troubleshooting

### "Cannot reach API from Web"
- Verify `SEMSE_API_BASE_URL` in Web service points to `http://semse-api.railway.internal:4000`
- Check API service is running: `railway logs --service semse-api`

### "Ollama timeout"
- Increase `OLLAMA_TIMEOUT_MS` if using CPU-based Railway (default 120s is safe)
- Check Ollama memory: `railway logs --service semse-ollama | grep "loaded"`
- GPU instances need less timeout (30s is typical)

### "401 Unauthorized from API"
- Verify `SEMSE_BOOTSTRAP_TOKEN` matches between API and Worker/Web
- Check token is not empty or whitespace
- Restart services after changing tokens

## References

- [Railway Private Networks](https://docs.railway.app/deploy/private-networking)
- [Railway Variables Documentation](https://docs.railway.app/develop/variables)
- [SEMSE Constitution](../../docs/SEMSE_CONSTITUTION.md)
- [Auth Design](../../docs/auth.md)
