ALTER TABLE "OwnerReviewCycle"
  ADD COLUMN "scopeKind" TEXT,
  ADD COLUMN "scopeRef" TEXT,
  ADD COLUMN "scopeLabel" TEXT,
  ADD CONSTRAINT "OwnerReviewCycle_scope_complete_check" CHECK (
    ("scopeKind" IS NULL AND "scopeRef" IS NULL AND "scopeLabel" IS NULL)
    OR ("scopeKind" IS NOT NULL AND "scopeKind" IN ('JOB', 'FREE_PROJECT')
      AND "scopeRef" IS NOT NULL AND length(trim("scopeRef")) > 0
      AND "scopeLabel" IS NOT NULL AND length(trim("scopeLabel")) > 0)
  );
