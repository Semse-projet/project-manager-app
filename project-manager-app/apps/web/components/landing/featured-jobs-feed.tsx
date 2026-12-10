"use client";

import React from "react";
import { ArrowRight } from "lucide-react";
import { formatPublicMoneyRange } from "@semse/schemas";
import { PublicLandingFeaturedJob } from "../../lib/public-landing";

interface FeaturedJobsFeedProps {
  jobs: PublicLandingFeaturedJob[];
}

const URGENCY_LABELS: Record<string, string> = {
  urgent: "Urgente",
  high: "Alta",
  medium: "Media",
  standard: "Estándar",
  low: "Baja",
};

function jobStatusBadge(status: string) {
  const labels: Record<string, { text: string; css: string }> = {
    POSTED: { text: "Activo / Recibiendo propuestas", css: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
    PUBLISHED: { text: "Activo / Recibiendo propuestas", css: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
    IN_PROGRESS: { text: "En ejecución", css: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
    REVIEW: { text: "En revisión de entrega", css: "bg-purple-500/10 text-purple-600 dark:text-purple-400" },
    AWARDED: { text: "Asignado", css: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
    COMPLETED: { text: "Completado y pagado", css: "bg-slate-500/10 text-slate-600 dark:text-slate-400" },
  };

  const current = labels[status] ?? { text: status, css: "bg-slate-500/10 text-slate-600 dark:text-slate-400" };
  
  return (
    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${current.css}`}>
      <span className="relative flex h-2 w-2">
        {status === "POSTED" || status === "PUBLISHED" ? (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
        ) : null}
        <span className={`relative inline-flex rounded-full h-2 w-2 ${
          status === "POSTED" || status === "PUBLISHED" ? "bg-emerald-500" :
          status === "IN_PROGRESS" ? "bg-blue-500" :
          status === "REVIEW" ? "bg-purple-500" : "bg-slate-400"
        }`}></span>
      </span>
      {current.text}
    </span>
  );
}

export function FeaturedJobsFeed({ jobs }: FeaturedJobsFeedProps) {
  // Real requests only, in the order the API returned them. Nothing here rotates
  // or refreshes: the list is a snapshot taken when the page was rendered.
  const items = jobs;

  return (
    <div className="max-w-5xl mx-auto px-4">
      {/* Live Feed Header Bar */}
      <div className="flex justify-between items-center mb-6 pb-4 border-b border-slate-200/50 dark:border-slate-800/60">
        <div className="flex items-center gap-2">
          <span className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 uppercase tracking-widest">
            Solicitudes publicadas
          </span>
        </div>
      </div>

      {/* Feed Stack */}
      <div className="space-y-4">
        {items.slice(0, 4).map((job) => (
          <div
            key={job.id}
            className="group/item bg-white dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-800/80 hover:border-blue-500/50 dark:hover:border-blue-500/50 rounded-2xl p-6 shadow-sm hover:shadow-lg transition-all duration-350 relative overflow-hidden flex flex-col md:flex-row justify-between gap-6"
          >
            {/* Glowing Accent Border on active */}
            <div className="absolute left-0 top-0 h-full w-1.5 bg-gradient-to-b from-blue-500 to-indigo-500 opacity-0 group-hover/item:opacity-100 transition-opacity duration-300" />

            {/* Left Block: Info */}
            <div className="flex-1 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                {jobStatusBadge(job.status)}
                
                <span className="text-[11px] text-slate-400 dark:text-slate-500 font-bold tracking-wide uppercase">
                  {job.category ?? "General"}{job.location ? ` · 📍 ${job.location}` : ""}
                </span>
              </div>

              <div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white group-hover/item:text-blue-600 dark:group-hover/item:text-blue-400 transition-colors duration-250">
                  {job.title}
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed mt-1 line-clamp-2">
                  {job.scope}
                </p>
              </div>
            </div>

            {/* Right Block: Budget & CTA */}
            <div className="flex flex-row md:flex-col justify-between md:justify-center items-center md:items-end gap-4 shrink-0 border-t md:border-t-0 md:border-l border-slate-100 dark:border-slate-800/60 pt-4 md:pt-0 md:pl-6">
              <div className="text-left md:text-right">
                <div className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-widest leading-none mb-1">
                  Presupuesto
                </div>
                <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                  {job.budgetMin !== null
                    ? formatPublicMoneyRange(job.budgetMin, job.budgetMax)
                    : "Por definir"}
                </div>
                <div className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase mt-0.5">
                  Urgencia: <span className={
                    job.urgency === "urgent" ? "text-red-500 font-extrabold" :
                    job.urgency === "high" ? "text-amber-500" : "text-slate-400"
                  }>{URGENCY_LABELS[job.urgency ?? "standard"] ?? "Estándar"}</span>
                </div>
              </div>

              <a
                href={`/worker/apply/${job.id}`}
                className="inline-flex items-center gap-1 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 group-hover/item:bg-blue-600 group-hover/item:text-white text-slate-700 dark:text-slate-300 font-bold text-xs shadow-sm active:scale-98 transition-all duration-200"
              >
                <span>Postularme</span>
                <ArrowRight size={14} className="transform group-hover/item:translate-x-0.5 transition-transform" />
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
