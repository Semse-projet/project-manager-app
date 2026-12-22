-- Historial de conversaciones de Prometeo por usuario y tenant.
-- No reutiliza PrometeoUserMemory (hechos), ConversationSession (publicación)
-- ni CommunicationThread (mensajería entre personas).
CREATE TABLE "PrometeoConversation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "title" TEXT NOT NULL,
    "messages" JSONB NOT NULL DEFAULT '[]',
    "searchText" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrometeoConversation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PrometeoConversation_tenantId_userId_updatedAt_idx" ON "PrometeoConversation"("tenantId", "userId", "updatedAt");
CREATE INDEX "PrometeoConversation_tenantId_userId_projectId_idx" ON "PrometeoConversation"("tenantId", "userId", "projectId");

ALTER TABLE "PrometeoConversation" ADD CONSTRAINT "PrometeoConversation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
