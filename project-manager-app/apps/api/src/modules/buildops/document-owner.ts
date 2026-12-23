import type { PrismaService } from "../../infrastructure/prisma/prisma.service.js";
import { SOURCE_DOCUMENTS_KEY } from "./buildops-source-documents.js";

/**
 * True when an uploaded file is already a document of another organization of the same tenant: on one of its plans,
 * or as Evidence of a job it takes no part in. Storage keys only carry the tenant, so without this anyone in the
 * tenant who learned a key could read the PDF or attach it to their own plan. A file nobody attached yet has no
 * recorded owner; its key is random and only its uploader received it.
 */
export async function documentOfAnotherOrg(
  prisma: Pick<PrismaService, "buildOpsProject" | "evidence">,
  input: { tenantId: string; orgId: string; key: string },
): Promise<boolean> {
  const plan = await prisma.buildOpsProject.findFirst({
    where: { tenantId: input.tenantId, orgId: { not: input.orgId }, sourceToolInput: { path: [SOURCE_DOCUMENTS_KEY], array_contains: [{ key: input.key }] } },
    select: { id: true },
  });
  if (plan) return true;
  const evidence = await prisma.evidence.findMany({
    where: { tenantId: input.tenantId, bucketKey: input.key },
    select: { project: { select: { assignedProOrgId: true, job: { select: { clientOrgId: true } } } } },
  });
  return evidence.length > 0 && !evidence.some((e) => e.project.assignedProOrgId === input.orgId || e.project.job.clientOrgId === input.orgId);
}
