-- Knowledge facts were tenant-scoped. Organizations that share a tenant must
-- not read or change each other's facts. orgId is the creator's session org.
--
-- Backfill: only when the fact is linked to a worklog and the project org is
-- unambiguous.
--   * client org and assigned pro org are the same value, or
--   * the creator has exactly one ACTIVE membership among those two orgs.
-- Everything else stays NULL and is visible only to OPS_ADMIN until assigned.
-- Facts with no worklog are not guessed from the creator's other memberships.

ALTER TABLE "KnowledgeFact" ADD COLUMN "orgId" TEXT;

UPDATE "KnowledgeFact" AS fact
SET "orgId" = chosen."orgId"
FROM (
  SELECT
    fact_row.id,
    CASE
      WHEN job."clientOrgId" = project."assignedProOrgId" THEN job."clientOrgId"
      WHEN (
        SELECT COUNT(DISTINCT membership."orgId")
        FROM "Membership" AS membership
        WHERE membership."userId" = fact_row."createdBy"
          AND membership.status = 'ACTIVE'
          AND membership."orgId" IN (job."clientOrgId", project."assignedProOrgId")
      ) = 1 THEN (
        SELECT membership."orgId"
        FROM "Membership" AS membership
        WHERE membership."userId" = fact_row."createdBy"
          AND membership.status = 'ACTIVE'
          AND membership."orgId" IN (job."clientOrgId", project."assignedProOrgId")
        LIMIT 1
      )
      ELSE NULL
    END AS "orgId"
  FROM "KnowledgeFact" AS fact_row
  JOIN "WorklogEntry" AS worklog ON worklog.id = fact_row."worklogId"
  JOIN "FieldUnit" AS unit ON unit.id = worklog."fieldUnitId"
  JOIN "Project" AS project ON project.id = unit."projectId"
  JOIN "Job" AS job ON job.id = project."jobId"
  WHERE fact_row."worklogId" IS NOT NULL
) AS chosen
WHERE fact.id = chosen.id
  AND chosen."orgId" IS NOT NULL;

CREATE INDEX "KnowledgeFact_tenantId_orgId_idx" ON "KnowledgeFact"("tenantId", "orgId");

ALTER TABLE "KnowledgeFact" ADD CONSTRAINT "KnowledgeFact_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Org"("id") ON DELETE SET NULL ON UPDATE CASCADE;
