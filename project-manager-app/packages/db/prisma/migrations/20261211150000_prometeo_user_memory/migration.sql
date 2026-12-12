-- Memoria de Prometeo por usuario y tenant. No reutiliza AgentMemory:
-- esa tabla se lista por proyecto sin filtrar usuario.
CREATE TABLE "PrometeoUserMemory" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrometeoUserMemory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PrometeoUserMemory_tenantId_userId_updatedAt_idx" ON "PrometeoUserMemory"("tenantId", "userId", "updatedAt");
CREATE INDEX "PrometeoUserMemory_tenantId_userId_projectId_idx" ON "PrometeoUserMemory"("tenantId", "userId", "projectId");

ALTER TABLE "PrometeoUserMemory" ADD CONSTRAINT "PrometeoUserMemory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
