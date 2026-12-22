import { NextRequest, NextResponse } from "next/server";
import { decodeSession, SESSION_COOKIE } from "@/lib/auth";
import { languageCookie } from "@/lib/language-preference";
import { CLIENT_QUOTE_ENTRY, forbiddenCopy, proQuoteEnabled, proQuoteEntry } from "@/lib/pro-quote-access";

/**
 * Public entry for "Prepare a proposal" (spec ui.professional-quote-native, section 6).
 * HEAD: 204 when the professional quote is on, 404 when off, so the landing can hide the button.
 * GET: off 404; signed out to login and back; not a professional 403 with a link to the client estimate;
 * a professional to the native screen in the chosen language. The real session decides; there is no
 * local frame, port or fictitious account here.
 */
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export function HEAD() {
  return new NextResponse(null, { status: proQuoteEnabled(process.env) ? 204 : 404, headers: noStore });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function GET(req: NextRequest) {
  const cookie = req.cookies.get(SESSION_COOKIE)?.value;
  const session = cookie ? await decodeSession(cookie) : null;
  const entry = proQuoteEntry({ env: process.env, lang: req.nextUrl.searchParams.get("lang"), roles: session ? session.roles : null });
  if (entry.kind === "off") return new NextResponse(null, { status: 404, headers: noStore });
  // Relative Location, as in app/logout: behind a proxy req.url carries the internal host, and an
  // absolute redirect built from it would send the visitor to an address that is not the app's.
  const redirectTo = (location: string) => new NextResponse(null, { status: 307, headers: { ...noStore, Location: location } });
  if (entry.kind === "login") return redirectTo(entry.location);
  if (entry.kind === "open") {
    const res = redirectTo(entry.location);
    // The app renders in the language the visitor chose on the landing.
    res.headers.append("Set-Cookie", languageCookie(entry.lang, req.nextUrl.protocol === "https:"));
    return res;
  }
  const t = forbiddenCopy(entry.lang);
  const html = `<!doctype html><html lang="${entry.lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>${escapeHtml(t.title)}</title><style>body{font:16px/1.5 system-ui;margin:0;padding:1.5rem;max-width:40rem}a{display:inline-block;padding:.75rem 1rem;min-height:44px}</style>`
    + `<main><h1>${escapeHtml(t.title)}</h1><p>${escapeHtml(t.body)}</p><a href="${CLIENT_QUOTE_ENTRY}">${escapeHtml(t.link)}</a></main></html>`;
  return new NextResponse(html, { status: 403, headers: { ...noStore, "Content-Type": "text/html; charset=utf-8" } });
}
