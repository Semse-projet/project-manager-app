-- labor.owner-email-confirmation v0.4: avisos e invitación dentro del correo (docs/specs/labor/owner-email-confirmation.spec.md).
-- Solo una columna opcional y tablas nuevas; no toca datos existentes.

-- AlterTable
ALTER TABLE "OwnerReviewCycle" ADD COLUMN     "invitationWorkerUserId" TEXT;

-- CreateTable
CREATE TABLE "OwnerReviewNotice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "crewId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),

    CONSTRAINT "OwnerReviewNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnerReferral" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "crewId" TEXT NOT NULL,
    "workerUserId" TEXT NOT NULL,
    "invitedByUserId" TEXT NOT NULL,
    "contactHash" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "sentAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "resendCount" INTEGER NOT NULL DEFAULT 0,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OwnerReferral_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OwnerReviewNotice_cycleId_author_createdAt_idx" ON "OwnerReviewNotice"("cycleId", "author", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerReferral_tokenHash_key" ON "OwnerReferral"("tokenHash");

-- CreateIndex
CREATE INDEX "OwnerReferral_tenantId_contactHash_idx" ON "OwnerReferral"("tenantId", "contactHash");

-- CreateIndex
CREATE INDEX "OwnerReferral_tenantId_orgId_crewId_idx" ON "OwnerReferral"("tenantId", "orgId", "crewId");

-- AddForeignKey
ALTER TABLE "OwnerReviewNotice" ADD CONSTRAINT "OwnerReviewNotice_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "OwnerReviewCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

