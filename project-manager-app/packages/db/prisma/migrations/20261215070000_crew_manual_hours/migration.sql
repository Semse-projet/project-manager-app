-- CreateTable
CREATE TABLE "CrewRosterWorker" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "crewId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "addedBy" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedBy" TEXT,

    CONSTRAINT "CrewRosterWorker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrewManualHours" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "crewId" TEXT NOT NULL,
    "rosterWorkerId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "breakMinutes" INTEGER NOT NULL DEFAULT 0,
    "enteredBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECORDED',
    "voidedAt" TIMESTAMP(3),
    "voidedBy" TEXT,
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrewManualHours_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CrewRosterWorker_tenantId_orgId_crewId_status_idx" ON "CrewRosterWorker"("tenantId", "orgId", "crewId", "status");

-- CreateIndex
CREATE INDEX "CrewManualHours_tenantId_orgId_crewId_status_startedAt_idx" ON "CrewManualHours"("tenantId", "orgId", "crewId", "status", "startedAt");

-- CreateIndex
CREATE INDEX "CrewManualHours_rosterWorkerId_status_startedAt_idx" ON "CrewManualHours"("rosterWorkerId", "status", "startedAt");
