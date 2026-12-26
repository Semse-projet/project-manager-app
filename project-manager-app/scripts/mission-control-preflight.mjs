import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// F4 T-062A: readiness only. No actions, bootstrap, flag changes or session writes.
export async function runPreflight({ apiUrl, token }, fetchImpl = fetch) {
  const report = { status: "BLOCKED", canaryVerified: false, checks: [] };
  let origin;
  try {
    const url = new URL(apiUrl);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
      || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
      throw new Error("invalid origin");
    }
    origin = url.origin;
  } catch {
    report.checks.push({ name: "configuration", status: "BLOCKED", code: "INVALID_API_ORIGIN" });
    return report;
  }
  if (typeof token !== "string" || !token.trim()) {
    report.checks.push({ name: "credentials", status: "BLOCKED", code: "MISSING_OPS_ACCESS_TOKEN" });
    return report;
  }

  async function check(name, path, validate, authenticated = true) {
    try {
      const response = await fetchImpl(new URL(path, origin), {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: {
          accept: "application/json",
          ...(authenticated ? { authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!response.ok) {
        report.checks.push({ name, status: "FAILED", code: "HTTP_ERROR", httpStatus: response.status });
        return false;
      }
      const body = await response.json();
      const valid = validate(body?.data);
      report.checks.push({ name, status: valid ? "PASS" : "FAILED", code: valid ? "OK" : "CONTRACT_OR_READINESS_FAILED" });
      return valid;
    } catch {
      // Do not log upstream bodies, exception messages, URLs or authorization.
      report.checks.push({ name, status: "FAILED", code: "NETWORK_OR_RESPONSE_ERROR" });
      return false;
    }
  }

  report.status = "FAILED";
  if (!await check("health", "/v1/health", (data) => data?.status === "ok" && data.persistence === "prisma", false)) return report;
  if (!await check("identity", "/v1/auth/me", (data) => data?.tenantId === "tenant_default"
    && Array.isArray(data.roles) && data.roles.includes("OPS_ADMIN"))) return report;
  if (!await check("runbooks", "/v1/ops/mission-control/runbooks", (data) => data?.enabled === true
    && Array.isArray(data.runbooks) && data.runbooks.some((item) => item?.id === "signal-triage-v1"))) return report;
  if (!await check("exceptions", "/v1/ops/mission-control/exceptions?limit=1", (data) => data?.enabled === true
    && Array.isArray(data.items) && Array.isArray(data.sourceErrors) && data.sourceErrors.length === 0)) return report;
  report.status = "PASS";
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const report = await runPreflight({
    apiUrl: process.env.SEMSE_API_URL,
    token: process.env.SEMSE_OPS_ACCESS_TOKEN,
  });
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.status === "PASS" ? 0 : report.status === "BLOCKED" ? 2 : 1;
}
