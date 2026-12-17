import type { Metadata } from "next";
import type { ReactNode } from "react";
import { OWNER_PAGE_PALETTE } from "../../components/owner-review/ownerPagePalette";

export const metadata: Metadata = {
  title: "Invitación a SEMSEproject",
  robots: { index: false, follow: false },
  referrer: "no-referrer"
};

export default function OwnerInvitationLayout({ children }: { children: ReactNode }) {
  return <div style={OWNER_PAGE_PALETTE}>{children}</div>;
}
