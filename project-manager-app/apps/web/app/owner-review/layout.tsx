import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Revisión semanal",
  robots: { index: false, follow: false },
  referrer: "no-referrer"
};

export default function OwnerReviewLayout({ children }: { children: ReactNode }) {
  return <div style={{ minHeight: "100vh", background: "var(--bg)", color: "var(--ink)" }}>{children}</div>;
}
