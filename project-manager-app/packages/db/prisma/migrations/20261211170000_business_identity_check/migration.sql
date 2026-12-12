-- CreateTable
CREATE TABLE "BusinessIdentityCheck" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "einHash" TEXT NOT NULL,
    "einLast4" TEXT NOT NULL,
    "declaredLegalName" TEXT NOT NULL,
    "legalNameNormalized" TEXT NOT NULL,
    "documentLegalName" TEXT,
    "documentKind" TEXT,
    "verdict" TEXT NOT NULL,
    "reportJson" JSONB NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessIdentityCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BusinessIdentityCheck_tenantId_einHash_idx" ON "BusinessIdentityCheck"("tenantId", "einHash");

-- CreateIndex
CREATE INDEX "BusinessIdentityCheck_tenantId_orgId_cycleId_createdAt_idx" ON "BusinessIdentityCheck"("tenantId", "orgId", "cycleId", "createdAt");
