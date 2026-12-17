-- INC-C8-MAIL-001: declaraciones de días sin horas y copias inmutables de cada versión del correo.
-- Solo crea tablas nuevas; no toca filas existentes.

-- CreateTable
CREATE TABLE "CrewDayDeclaration" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "crewId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "workerRef" TEXT,
    "reason" TEXT,
    "declaredBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECORDED',
    "voidedAt" TIMESTAMP(3),
    "voidedBy" TEXT,
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrewDayDeclaration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnerReviewSendSnapshot" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "sendSeq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "manifestSha256" TEXT NOT NULL,
    "manifestJsonl" TEXT NOT NULL,
    "previousManifestSha256" TEXT,
    "correctionReason" TEXT,
    "subject" TEXT NOT NULL,
    "textRedacted" TEXT NOT NULL,
    "bodySha256" TEXT NOT NULL,
    "coverageState" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnerReviewSendSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CrewDayDeclaration_tenantId_orgId_crewId_status_dayKey_idx" ON "CrewDayDeclaration"("tenantId", "orgId", "crewId", "status", "dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerReviewSendSnapshot_cycleId_sendSeq_key" ON "OwnerReviewSendSnapshot"("cycleId", "sendSeq");

-- CreateIndex
CREATE INDEX "OwnerReviewSendSnapshot_tenantId_orgId_cycleId_idx" ON "OwnerReviewSendSnapshot"("tenantId", "orgId", "cycleId");
