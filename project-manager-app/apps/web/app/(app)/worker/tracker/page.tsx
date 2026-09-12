import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { decodeSession, SESSION_COOKIE } from "../../../../lib/auth";
import WorkerTrackerClient from "./tracker-client";

export const dynamic = "force-dynamic";

export default async function WorkerTrackerPage() {
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = cookie ? await decodeSession(cookie) : null;
  if (!session) redirect("/login");
  const actorScope = JSON.stringify([session.tenantId, session.orgId, session.userId]);
  return <WorkerTrackerClient key={actorScope} actorScope={actorScope} />;
}
