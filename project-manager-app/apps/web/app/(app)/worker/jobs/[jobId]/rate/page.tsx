"use client";

import { useCallback, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { fetchJob, fetchJobContract } from "../../../../../semse-api";
import { NotificationBanner } from "../../../../../components/notifications/NotificationBanner";
import { RateJobFlow, type RateTarget } from "../../../../../components/feedback/RateJobFlow";

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export default function WorkerRateJobPage() {
  const { jobId } = useParams<{ jobId: string }>();
  const [jobTitle, setJobTitle] = useState("");

  const loadTarget = useCallback(async (): Promise<RateTarget> => {
    const [job, contract] = await Promise.all([
      fetchJob(jobId) as Promise<Record<string, unknown>>,
      // Sin contrato no hay a quién calificar; no es un error de carga.
      fetchJobContract(jobId).catch(() => null),
    ]);
    const title = text(job.title);
    if (text(job.status).toLowerCase() !== "completed") {
      return { kind: "not_eligible", title, reason: "Podrás calificar al cliente cuando el trabajo esté marcado como completado." };
    }
    const clientUserId = text(contract?.clientUserId);
    if (!clientUserId) {
      return { kind: "not_eligible", title, reason: "No encontramos el contrato de este trabajo, así que todavía no se puede calificar al cliente." };
    }
    const name = text(contract?.clientEmail) || text(job.clientEmail) || "el cliente";
    return { kind: "ready", title, counterpartUserId: clientUserId, counterpartName: name };
  }, [jobId]);

  return (
    <div style={{ maxWidth: "560px", margin: "0 auto", padding: "24px 16px" }}>
      <NotificationBanner audience="worker" />

      <Link
        href={`/worker/jobs/${jobId}`}
        style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13, color: "var(--muted)", textDecoration: "none", marginBottom: 16, minHeight: 44 }}
      >
        <ArrowLeft size={14} aria-hidden="true" />
        Volver al trabajo
      </Link>

      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 20, fontWeight: 800, color: "var(--ink)", margin: "0 0 4px" }}>Califica al cliente</h1>
        {jobTitle && <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>{jobTitle}</p>}
      </div>

      <RateJobFlow
        jobId={jobId}
        counterpartNoun="el cliente"
        loadTarget={loadTarget}
        onTitle={setJobTitle}
        jobHref={`/worker/jobs/${jobId}`}
        reviewsHref="/worker/review"
        jobsHref="/worker/jobs"
      />
    </div>
  );
}
