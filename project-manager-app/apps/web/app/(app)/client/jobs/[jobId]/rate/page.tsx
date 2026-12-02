"use client";

import { useCallback, useState } from "react";
import { useParams } from "next/navigation";
import { fetchJob, fetchJobBids } from "../../../../../semse-api";
import { NotificationBanner } from "../../../../../components/notifications/NotificationBanner";
import { ClientPageHeader } from "../../../../../components/client/ClientPageHeader";
import { RateJobFlow, type RateTarget } from "../../../../../components/feedback/RateJobFlow";

export default function RateJobPage() {
  const { jobId } = useParams<{ jobId: string }>();
  const [jobTitle, setJobTitle] = useState("");

  const loadTarget = useCallback(async (): Promise<RateTarget> => {
    const [job, bids] = await Promise.all([fetchJob(jobId), fetchJobBids(jobId)]);
    const title = job.title ?? "";
    if (String(job.status ?? "").toLowerCase() !== "completed") {
      return { kind: "not_eligible", title, reason: "Podrás calificar al profesional cuando el trabajo esté marcado como completado." };
    }
    const accepted = bids.find((b) => b.status === "accepted");
    const proUserId = accepted?.professionalUserId ?? accepted?.proUserId ?? null;
    if (!accepted || !proUserId) {
      return { kind: "not_eligible", title, reason: "Este trabajo no tiene un profesional asignado al que calificar." };
    }
    return { kind: "ready", title, counterpartUserId: proUserId, counterpartName: accepted.proEmail?.trim() || "el profesional" };
  }, [jobId]);

  return (
    <div style={{ maxWidth: "560px", margin: "0 auto" }}>
      <ClientPageHeader
        title="Califica el trabajo"
        subtitle={jobTitle || "Comparte tu experiencia con el profesional"}
        breadcrumbs={[
          { label: "Trabajos", href: "/client/jobs" },
          { label: jobTitle || "Trabajo", href: `/client/jobs/${jobId}` },
          { label: "Calificar" },
        ]}
        minHeight={82}
        actions={<NotificationBanner audience="client" />}
      />
      <RateJobFlow
        jobId={jobId}
        counterpartNoun="el profesional"
        loadTarget={loadTarget}
        onTitle={setJobTitle}
        jobHref={`/client/jobs/${jobId}`}
        reviewsHref="/client/reviews"
        jobsHref="/client/jobs"
      />
    </div>
  );
}
