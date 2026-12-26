import type { NextConfig } from "next";
import path from "node:path";

// Only the public, read-only map may be embedded in the hosted preview.
// Authenticated and mutation-capable routes always keep anti-clickjacking headers.
const isEmbeddedPreview = process.env.SEMSE_PREVIEW_EMBEDDED === "true";
const PREVIEW_MAP_PATH = "/semse-consciousness-map";

// Audit M4 (2026-11-25): the old policy allowed 'unsafe-eval' and let the
// browser connect to any http/https/ws/wss host, so an injected script could
// eval code and send data anywhere. Now:
//  - 'unsafe-eval' only in `next dev` (React Refresh needs it), never in builds;
//  - connect-src is same-origin plus the few third parties the browser really
//    calls (Stripe.js, the Agro weather widget), and ws: only in dev for HMR;
//  - Stripe.js may load its script and frames (checkout elements).
// 'unsafe-inline' stays in script-src for now: the App Router emits inline
// bootstrap scripts, and removing it needs per-request nonces (middleware +
// dynamic rendering). That is the next step, tracked in the PR.
// Extra connect hosts can be added at build time with
// SEMSE_CSP_CONNECT_SRC_EXTRA="https://a.example https://b.example".
const isDevServer = process.env.NODE_ENV === "development";

const STRIPE_SCRIPT_SRC = ["https://js.stripe.com"];
const STRIPE_FRAME_SRC = ["https://js.stripe.com", "https://hooks.stripe.com"];
const STRIPE_CONNECT_SRC = ["https://api.stripe.com", "https://m.stripe.network"];
const AGRO_WEATHER_CONNECT_SRC = ["https://api.open-meteo.com"];

function extraConnectSources(): string[] {
  return (process.env.SEMSE_CSP_CONNECT_SRC_EXTRA ?? "")
    .split(/[\s,]+/)
    .map((value) => value.trim())
    .filter((value) => /^(https|wss):\/\/[^\s;'"]+$/.test(value));
}

function contentSecurityPolicy(frameAncestors: string) {
  const scriptSrc = ["'self'", "'unsafe-inline'", ...(isDevServer ? ["'unsafe-eval'"] : []), ...STRIPE_SCRIPT_SRC];
  const connectSrc = [
    "'self'",
    ...STRIPE_CONNECT_SRC,
    ...AGRO_WEATHER_CONNECT_SRC,
    ...extraConnectSources(),
    ...(isDevServer ? ["ws:", "wss:", "http://localhost:*", "http://127.0.0.1:*"] : []),
  ];
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    frameAncestors,
    "form-action 'self'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    `script-src ${scriptSrc.join(" ")}`,
    `connect-src ${connectSrc.join(" ")}`,
    `frame-src 'self' ${STRIPE_FRAME_SRC.join(" ")}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join("; ");
}

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy("frame-ancestors 'none'"),
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains; preload",
  },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "same-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=(), serial=()",
  },
];

// Next.js applies the LAST matching value for a repeated header key. CSP
// frame-ancestors supersedes X-Frame-Options in current browsers; SAMEORIGIN
// remains as a restrictive fallback for older clients.
const embeddedPreviewMapHeaders = [
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy("frame-ancestors 'self' https://kimi.com https://*.kimi.com"),
  },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
];

// Sense Vision (spec: vision/sense-vision-field-library) is the one page that
// opens the camera via getUserMedia, which camera=() blocks outright. Next
// applies the LAST matching header with the same key, so this narrower entry
// overrides only camera — same-origin only, every other feature unchanged.
const senseVisionPermissionsPolicy = {
  key: "Permissions-Policy",
  value: "camera=(self), microphone=(), geolocation=(self), payment=(), usb=(), serial=()",
};

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  eslint: {
    // Auditoría 2026-11-25 (B6): el build ya no ignora errores de lint.
    ignoreDuringBuilds: false,
  },
  transpilePackages: ["@semse/ui", "@semse/schemas", "@semse/agents"],
  experimental: {
    webpackBuildWorker: false,
    useWasmBinary: true,
    // Bodies over this size reach a route cut short after the middleware (default 10 MB). The quote
    // reads PDFs up to 12 MB (MAX_PDF_BYTES). Each upload is held in memory, so keep it just above.
    middlewareClientMaxBodySize: "13mb",
  },
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/worker/sense-vision",
        headers: [senseVisionPermissionsPolicy],
      },
      ...(isEmbeddedPreview
        ? [{ source: PREVIEW_MAP_PATH, headers: embeddedPreviewMapHeaders }]
        : []),
    ];
  },
  async rewrites() {
    return [
      {
        source: "/como-funciona",
        destination: "/?semse_usage_guide=1",
      },
    ];
  },
};

export default nextConfig;
