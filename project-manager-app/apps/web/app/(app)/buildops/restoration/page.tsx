import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { decodeSession, SESSION_COOKIE } from "@/lib/auth";
import { RestorationEstimateScreen } from "@/components/buildops/restoration/RestorationEstimateScreen";

export const dynamic = "force-dynamic";

/**
 * Local preview: a professional turns a restoration scope into an estimate and a draft BuildOps plan.
 * Off unless SEMSE_LOCAL_RESTORATION_ESTIMATE=1 outside production, like the API routes it calls.
 * The role shown here is only a hint for the screen; the API checks it again on every call.
 */
export default async function RestorationEstimatePage() {
  if (process.env.SEMSE_LOCAL_RESTORATION_ESTIMATE !== "1" || process.env.NODE_ENV === "production") notFound();
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = cookie ? await decodeSession(cookie) : null;
  const access = session?.roles.includes("PRO") ? "ok" : session ? "not_pro" : "signed_out";
  return <RestorationEstimateScreen access={access} />;
}
