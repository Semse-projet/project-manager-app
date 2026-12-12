-- Valoración de una respuesta de Prometeo. No reutiliza PrometeoChunkFeedback:
-- esa tabla es de fragmentos de documentos, no de la respuesta del chat.
CREATE TABLE "PrometeoReplyFeedback" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rating" TEXT NOT NULL,
    "comment" TEXT,
    "prompt" TEXT NOT NULL,
    "response" TEXT NOT NULL,
    "contextSnapshot" TEXT,
    "model" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PrometeoReplyFeedback_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PrometeoReplyFeedback_tenantId_rating_createdAt_idx" ON "PrometeoReplyFeedback"("tenantId", "rating", "createdAt");
CREATE INDEX "PrometeoReplyFeedback_tenantId_userId_idx" ON "PrometeoReplyFeedback"("tenantId", "userId");

ALTER TABLE "PrometeoReplyFeedback" ADD CONSTRAINT "PrometeoReplyFeedback_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
