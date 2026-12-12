"use client";

import Link from "next/link";
import { MailCheck } from "lucide-react";
import { OwnerReviewWorkspace } from "../../../../components/owner-review/OwnerReviewWorkspace";

// Spec: docs/specs/labor/owner-email-confirmation.spec.md (APPROVED v0.3).
// CLIENT holds org:labor:manage; the API rejects anyone without it (403)
// and answers 404 while SEMSE_OWNER_EMAIL_APPROVAL_ENABLED is off.
export default function ClientOwnerReviewPage() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 1200 }}>
      <header>
        <Link href="/client/crews" style={{ color: "var(--muted)", fontSize: 12, fontWeight: 600, textDecoration: "none" }}>
          ← Obras y cuadrillas
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 12 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 14,
              display: "grid",
              placeItems: "center",
              background: "color-mix(in srgb, var(--brand) 14%, transparent)"
            }}
          >
            <MailCheck size={20} style={{ color: "var(--brand)" }} aria-hidden />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: "var(--ink)" }}>Confirmación del dueño</h1>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--muted)" }}>
              Cada jueves el dueño recibe por correo las horas de la semana y el plan de la siguiente, y responde sin abrir una cuenta.
            </p>
          </div>
        </div>
      </header>
      <OwnerReviewWorkspace />
    </div>
  );
}
