/**
 * Audit M2 (2026-11-25): Swagger used to be mounted on every boot, so the
 * production API served a full map of ~900 routes at /v1/docs and
 * /v1/docs-json to anyone. The docs are now mounted only outside production,
 * or in production when an operator explicitly opts in with
 * SEMSE_API_DOCS_ENABLED=true (e.g. a private QA service).
 */
export const API_DOCS_PATH = "v1/docs";
export const API_DOCS_JSON_PATH = "v1/docs-json";

export function apiDocsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const optIn = env.SEMSE_API_DOCS_ENABLED?.trim().toLowerCase();
  if (optIn === "true") return true;
  if (optIn === "false") return false;
  return env.NODE_ENV !== "production";
}
