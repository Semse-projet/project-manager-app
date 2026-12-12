import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../infrastructure/prisma/prisma.service.js";
import {
  extractMemoryFacts,
  memoryScope,
  summarizeMemories,
  type PrometeoMemoryKind,
  type PrometeoMemoryRow,
} from "./prometeo-memory.logic.js";

@Injectable()
export class PrometeoMemoryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(tenantId: string, userId: string, projectId?: string | null): Promise<PrometeoMemoryRow[]> {
    const rows = await this.prisma.prometeoUserMemory.findMany({
      where: projectId
        ? { ...memoryScope(tenantId, userId), OR: [{ projectId }, { projectId: null }] }
        : memoryScope(tenantId, userId),
      orderBy: { updatedAt: "desc" },
      take: 40,
    });
    return rows.map(toRow);
  }

  async create(input: {
    tenantId: string;
    userId: string;
    projectId?: string | null;
    kind: PrometeoMemoryKind;
    text: string;
  }): Promise<PrometeoMemoryRow> {
    const text = input.text.replace(/\s+/g, " ").trim().slice(0, 180);
    const existing = await this.prisma.prometeoUserMemory.findFirst({
      where: { ...memoryScope(input.tenantId, input.userId), text },
    });
    if (existing) return toRow(existing);
    const row = await this.prisma.prometeoUserMemory.create({
      data: {
        tenantId: input.tenantId,
        userId: input.userId,
        projectId: input.projectId ?? null,
        kind: input.kind,
        text,
      },
    });
    return toRow(row);
  }

  /** Borra solo si el recuerdo es de este usuario y este tenant. */
  async remove(tenantId: string, userId: string, id: string): Promise<boolean> {
    const result = await this.prisma.prometeoUserMemory.deleteMany({
      where: memoryScope(tenantId, userId, id),
    });
    return result.count > 0;
  }

  async captureAndSummarize(input: {
    tenantId: string;
    userId: string;
    projectId?: string | null;
    message: string;
  }): Promise<string> {
    for (const fact of extractMemoryFacts(input.message)) {
      await this.create({ ...input, kind: fact.kind, text: fact.text });
    }
    const rows = await this.list(input.tenantId, input.userId, input.projectId);
    return summarizeMemories(rows, { projectId: input.projectId });
  }
}

function toRow(row: {
  id: string;
  tenantId: string;
  userId: string;
  projectId: string | null;
  kind: string;
  text: string;
  updatedAt?: Date | string;
}): PrometeoMemoryRow {
  const updatedAt = row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt;
  return {
    id: row.id,
    tenantId: row.tenantId,
    userId: row.userId,
    projectId: row.projectId,
    kind: row.kind,
    text: row.text,
    updatedAt,
  };
}
