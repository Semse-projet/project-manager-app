-- labor.owner-email-confirmation: ciclo semanal del dueño por correo (docs/specs/labor/owner-email-confirmation.spec.md).
-- Solo tablas nuevas; no toca datos existentes. Se aplica únicamente con el despliegue que apruebe el responsable.

-- CreateTable
CREATE TABLE "OwnerReviewCycle" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "crewId" TEXT NOT NULL,
    "cycleDate" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL DEFAULT 'America/New_York',
    "ownerEmail" TEXT NOT NULL,
    "ownerFirstName" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "progressJson" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "manifestSha256" TEXT,
    "manifestHeader" JSONB,
    "manifestJsonl" TEXT,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "lastSentAt" TIMESTAMP(3),
    "nextSendAt" TIMESTAMP(3),
    "returnReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OwnerReviewCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnerApprovalLink" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "dayKey" TEXT,
    "noticeId" TEXT,
    "manifestSha256" TEXT NOT NULL,
    "sendSeq" INTEGER NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "OwnerApprovalLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnerReviewLedgerEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "eventName" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "prevHash" TEXT NOT NULL,
    "hash" TEXT NOT NULL,

    CONSTRAINT "OwnerReviewLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OwnerReviewCycle_tenantId_orgId_status_idx" ON "OwnerReviewCycle"("tenantId", "orgId", "status");

-- CreateIndex
CREATE INDEX "OwnerReviewCycle_status_nextSendAt_idx" ON "OwnerReviewCycle"("status", "nextSendAt");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerReviewCycle_crewId_cycleDate_key" ON "OwnerReviewCycle"("crewId", "cycleDate");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerApprovalLink_tokenHash_key" ON "OwnerApprovalLink"("tokenHash");

-- CreateIndex
CREATE INDEX "OwnerApprovalLink_cycleId_sendSeq_idx" ON "OwnerApprovalLink"("cycleId", "sendSeq");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerReviewLedgerEntry_cycleId_seq_key" ON "OwnerReviewLedgerEntry"("cycleId", "seq");

-- AddForeignKey
ALTER TABLE "OwnerReviewCycle" ADD CONSTRAINT "OwnerReviewCycle_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OwnerApprovalLink" ADD CONSTRAINT "OwnerApprovalLink_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "OwnerReviewCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OwnerReviewLedgerEntry" ADD CONSTRAINT "OwnerReviewLedgerEntry_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "OwnerReviewCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

