/**
 * Enlaces de invitación (core.org-invitations AC-12 y AC-13).
 *
 * El token viaja en el fragmento (`/invitations/accept#token=…`), que el navegador no envía al
 * servidor. Un enlace antiguo con `?token=` ya expuso el secreto en la petición inicial: no se
 * convierte en seguro, se rechaza con un mensaje neutro y se pide una invitación nueva.
 */
export type InvitationTokenRead =
  | { kind: "token"; token: string }
  | { kind: "legacy" }
  | { kind: "ambiguous" }
  | { kind: "missing" };

export function invitationAcceptLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/invitations/accept#token=${encodeURIComponent(token)}`;
}

export function readInvitationToken(search: string, hash: string): InvitationTokenRead {
  const query = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const fragment = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const inQuery = query.getAll("token").filter(Boolean);
  const inFragment = fragment.getAll("token").filter(Boolean);
  if (inQuery.length > 0 && inFragment.length > 0) return { kind: "ambiguous" };
  if (inQuery.length > 0) return { kind: "legacy" };
  if (inFragment.length > 1) return { kind: "ambiguous" };
  if (inFragment.length === 1 && inFragment[0].length >= 10) return { kind: "token", token: inFragment[0] };
  return { kind: "missing" };
}

