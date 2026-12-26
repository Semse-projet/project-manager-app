import { useSyncExternalStore } from "react";

export type AppRole = "worker" | "client" | "admin";
/** The address decides on role routes; on neutral ones (/agents, /buildops) the readable role cookie set at login. */
export function roleFor(pathname: string, cookie: string): AppRole {
  if (pathname.startsWith("/worker")) return "worker";
  if (pathname.startsWith("/admin")) return "admin";
  if (pathname.startsWith("/client")) return "client";
  const role = cookie.split(";").find((c) => c.trim().startsWith("semse_app_role="))?.split("=")[1]?.trim();
  return role === "admin" || role === "worker" ? role : "client";
}
const never = () => () => {};

/**
 * Role whose menu the app shell shows. The server cannot read the cookie, so the first browser render uses the
 * same answer as the server and the cookie applies right after. Reading it during render made React discard the
 * server's page on every neutral route.
 */
export function useAppRole(pathname: string): AppRole {
  return useSyncExternalStore(never, () => roleFor(pathname, document.cookie), () => roleFor(pathname, ""));
}
