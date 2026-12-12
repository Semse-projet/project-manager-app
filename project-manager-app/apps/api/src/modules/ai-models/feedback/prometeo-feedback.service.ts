import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../infrastructure/prisma/prisma.service.js";
import { negativeFeedbackWhere, normalizeReplyFeedback, type ReplyFeedbackInput } from "./prometeo-feedback.logic.js";

@Injectable()
export class PrometeoFeedbackService {
  constructor(private readonly prisma: PrismaService) {}

  async create(tenantId: string, userId: string, raw: unknown): Promise<ReplyFeedbackInput & { id: string; createdAt: string } | null> {
    const input = normalizeReplyFeedback(raw);
    if (!input) return null;
    const row = await this.prisma.prometeoReplyFeedback.create({
      data: { tenantId, userId, ...input },
    });
    return { id: row.id, createdAt: row.createdAt.toISOString(), ...input };
  }

  async listNegative(tenantId: string) {
    const rows = await this.prisma.prometeoReplyFeedback.findMany({
      where: negativeFeedbackWhere(tenantId),
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      rating: row.rating,
      comment: row.comment,
      prompt: row.prompt,
      response: row.response,
      contextSnapshot: row.contextSnapshot,
      model: row.model,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
