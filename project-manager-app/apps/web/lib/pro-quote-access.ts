// Who may open the professional quote, and where /cotizador/profesional sends them.
// Spec: docs/specs/ui/professional-quote-native.spec.md (sections 3, 4 and 6). Pure: no Next imports,
// so the rules are tested alone. The API applies the same variables again on every call.

type Env = Record<string, string | undefined>;
export type QuoteLanguage = "es" | "en";

/** The native screen. The public entry for landing and Site is /cotizador/profesional. */
export const PRO_QUOTE_SCREEN = "/buildops/restoration";
export const PRO_QUOTE_ENTRY = "/cotizador/profesional";
/** Where a signed-in client is pointed instead: their own estimate on the landing. */
export const CLIENT_QUOTE_ENTRY = "/#cotizador";

function localPreview(env: Env): boolean {
  return (env.NODE_ENV === "development" || env.NODE_ENV === "test") && env.SEMSE_LOCAL_RESTORATION_ESTIMATE === "1";
}

/** The screen and the calculation (consultation). Off by default. */
export function proQuoteEnabled(env: Env): boolean {
  return localPreview(env) || env.SEMSE_PRO_QUOTE_ENABLED === "1";
}

/** Uploading and reading PDFs, saving the draft plan and attaching documents. Never without the screen. */
export function proQuoteWritesEnabled(env: Env): boolean {
  return localPreview(env) || (env.SEMSE_PRO_QUOTE_ENABLED === "1" && env.SEMSE_PRO_QUOTE_WRITES === "1");
}

export function quoteLanguage(value: string | null | undefined): QuoteLanguage {
  return value === "en" ? "en" : "es";
}

export type ProQuoteEntry =
  | { kind: "off" }
  | { kind: "login"; location: string }
  | { kind: "forbidden"; lang: QuoteLanguage }
  | { kind: "open"; location: string; lang: QuoteLanguage };

/** Decision for GET /cotizador/profesional. `roles` is null when nobody is signed in. */
export function proQuoteEntry(input: { env: Env; lang: string | null | undefined; roles: readonly string[] | null }): ProQuoteEntry {
  if (!proQuoteEnabled(input.env)) return { kind: "off" };
  const lang = quoteLanguage(input.lang);
  if (input.roles === null) {
    const back = `${PRO_QUOTE_ENTRY}?${new URLSearchParams({ lang })}`;
    return { kind: "login", location: `/login?${new URLSearchParams({ from: back, lang })}` };
  }
  if (!input.roles.includes("PRO")) return { kind: "forbidden", lang };
  return { kind: "open", location: `${PRO_QUOTE_SCREEN}?${new URLSearchParams({ lang })}`, lang };
}

/** Text of the page shown to a signed-in user without the professional role. No internal data. */
export function forbiddenCopy(lang: QuoteLanguage) {
  return lang === "en"
    ? { title: "Professional access required", body: "This space is for contractors and companies preparing a proposal. To get an estimate for your own project, use the client estimate.", link: "Get an estimate for my project" }
    : { title: "Se requiere acceso profesional", body: "Este espacio es para contratistas y empresas que preparan una oferta. Para estimar tu propio proyecto, usa el cotizador del cliente.", link: "Cotizar mi proyecto" };
}
