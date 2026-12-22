import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { decodeSession, SESSION_COOKIE } from "@/lib/auth";
import { proQuoteEnabled, proQuoteWritesEnabled } from "@/lib/pro-quote-access";
import { RestorationEstimateScreen } from "@/components/buildops/restoration/RestorationEstimateScreen";

export const dynamic = "force-dynamic";

/**
 * Professional quote: a professional turns a restoration scope into an estimate and, with writes on, a draft
 * BuildOps plan. Off by default (spec ui.professional-quote-native, section 4), like the API routes it calls.
 * The role shown here is only a hint for the screen; the API checks it again on every call.
 */
export default async function RestorationEstimatePage() {
  if (!proQuoteEnabled(process.env)) notFound();
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = cookie ? await decodeSession(cookie) : null;
  const access = session?.roles.includes("PRO") ? "ok" : session ? "not_pro" : "signed_out";
  return <RestorationEstimateScreen access={access} writes={proQuoteWritesEnabled(process.env)} />;
}
