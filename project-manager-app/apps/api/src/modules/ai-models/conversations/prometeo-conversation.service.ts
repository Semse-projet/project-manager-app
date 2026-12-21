import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../infrastructure/prisma/prisma.service.js";
import {
  PROMETEO_CONVERSATION_LIST_LIMIT,
  appendConversationTurn,
  conversationScope,
  conversationSearchText,
  conversationTitleFromText,
  historyFromStoredMessages,
  parseStoredMessages,
  sanitizeConversationTitle,
  sanitizeSearchQuery,
  type PrometeoConversationMessage,
} from "./prometeo-conversation.logic.js";

export type PrometeoConversationSummary = {
  id: string;
  title: string;
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PrometeoConversationDetail = PrometeoConversationSummary & {
  messages: PrometeoConversationMessage[];
};

@Injectable()
export class PrometeoConversationService {
  constructor(private readonly prisma: PrismaService) {}

  async list(tenantId: string, userId: string, query?: string, projectId?: string | null): Promise<PrometeoConversationSummary[]> {
    const needle = sanitizeSearchQuery(query);
    const rows = await this.prisma.prometeoConversation.findMany({
      where: {
        ...conversationScope(tenantId, userId),
        ...(projectId ? { projectId } : {}),
        ...(needle
          ? {
            OR: [
              { title: { contains: needle, mode: "insensitive" } },
              { searchText: { contains: needle, mode: "insensitive" } },
            ],
          }
          : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: PROMETEO_CONVERSATION_LIST_LIMIT,
      select: { id: true, title: true, projectId: true, createdAt: true, updatedAt: true },
    });
    return rows.map(toSummary);
  }

  async get(tenantId: string, userId: string, id: string): Promise<PrometeoConversationDetail | null> {
    const row = await this.prisma.prometeoConversation.findFirst({
      where: conversationScope(tenantId, userId, id),
    });
    return row ? toDetail(row) : null;
  }

  async rename(tenantId: string, userId: string, id: string, title: string): Promise<PrometeoConversationSummary | null> {
    const nextTitle = sanitizeConversationTitle(title);
    if (!nextTitle) return null;
    const current = await this.get(tenantId, userId, id);
    if (!current) return null;
    const result = await this.prisma.prometeoConversation.updateMany({
      where: conversationScope(tenantId, userId, id),
      data: {
        title: nextTitle,
        searchText: conversationSearchText(nextTitle, current.messages),
      },
    });
    if (result.count === 0) return null;
    const updated = await this.get(tenantId, userId, id);
    return updated ? toSummary(updated) : null;
  }

  /** Borra solo si la conversación es de este usuario y este tenant. */
  async remove(tenantId: string, userId: string, id: string): Promise<boolean> {
    const result = await this.prisma.prometeoConversation.deleteMany({
      where: conversationScope(tenantId, userId, id),
    });
    return result.count > 0;
  }

  async historyForPrompt(
    tenantId: string,
    userId: string,
    threadId: string,
    maxTurns: number,
    maxChars: number,
  ): Promise<Array<{ role: "user" | "assistant"; content: string }>> {
    const conversation = await this.get(tenantId, userId, threadId);
    if (!conversation) return [];
    return historyFromStoredMessages(conversation.messages, maxTurns, maxChars);
  }

  async ownsThread(tenantId: string, userId: string, threadId: string): Promise<boolean> {
    const row = await this.prisma.prometeoConversation.findFirst({
      where: conversationScope(tenantId, userId, threadId),
      select: { id: true },
    });
    return Boolean(row);
  }

  async threadTakenByOther(tenantId: string, userId: string, threadId: string): Promise<boolean> {
    const row = await this.prisma.prometeoConversation.findFirst({
      where: { id: threadId },
      select: { tenantId: true, userId: true },
    });
    if (!row) return false;
    return row.tenantId !== tenantId || row.userId !== userId;
  }

  async replaceMessages(input: {
    tenantId: string;
    userId: string;
    threadId: string;
    messages: Array<{ role: "user" | "assistant"; content: string }>;
  }): Promise<boolean> {
    const existing = await this.prisma.prometeoConversation.findFirst({
      where: conversationScope(input.tenantId, input.userId, input.threadId),
    });
    if (!existing) return false;
    const previous = parseStoredMessages(existing.messages);
    const at = Date.now();
    const messages = parseStoredMessages(input.messages.map((message, index) => ({
      id: `r-${at}-${index + 1}`,
      role: message.role,
      content: message.content,
      at: at + index,
    })));
    const firstUser = messages.find((message) => message.role === "user")?.content;
    const previousFirst = previous.find((message) => message.role === "user")?.content;
    const title = previousFirst && existing.title === conversationTitleFromText(previousFirst) && firstUser
      ? conversationTitleFromText(firstUser)
      : existing.title;
    const searchText = conversationSearchText(title, messages);
    const result = await this.prisma.prometeoConversation.updateMany({
      where: conversationScope(input.tenantId, input.userId, input.threadId),
      data: {
        title,
        messages: messages as unknown as Prisma.InputJsonValue,
        searchText,
      },
    });
    return result.count > 0;
  }

  async appendTurn(input: {
    tenantId: string;
    userId: string;
    threadId: string;
    projectId?: string | null;
    userText: string;
    assistantText: string;
    attachments?: Array<{ name?: string; type?: string }>;
  }): Promise<void> {
    const existing = await this.prisma.prometeoConversation.findFirst({
      where: conversationScope(input.tenantId, input.userId, input.threadId),
    });
    const previous = existing ? parseStoredMessages(existing.messages) : [];
    const messages = appendConversationTurn(previous, {
      userText: input.userText,
      assistantText: input.assistantText,
      attachments: input.attachments,
    });
    const title = existing?.title || conversationTitleFromText(input.userText);
    const searchText = conversationSearchText(title, messages);
    const projectId = input.projectId ?? existing?.projectId ?? null;
    if (existing) {
      await this.prisma.prometeoConversation.updateMany({
        where: conversationScope(input.tenantId, input.userId, input.threadId),
        data: {
          title,
          projectId,
          messages: messages as unknown as Prisma.InputJsonValue,
          searchText,
        },
      });
      return;
    }
    if (await this.threadTakenByOther(input.tenantId, input.userId, input.threadId)) return;
    await this.prisma.prometeoConversation.create({
      data: {
        id: input.threadId,
        tenantId: input.tenantId,
        userId: input.userId,
        projectId,
        title,
        messages: messages as unknown as Prisma.InputJsonValue,
        searchText,
      },
    });
  }
}

function toSummary(row: {
  id: string;
  title: string;
  projectId: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}): PrometeoConversationSummary {
  return {
    id: row.id,
    title: row.title,
    projectId: row.projectId,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

function toDetail(row: {
  id: string;
  title: string;
  projectId: string | null;
  messages: unknown;
  createdAt: Date | string;
  updatedAt: Date | string;
}): PrometeoConversationDetail {
  return {
    ...toSummary(row),
    messages: parseStoredMessages(row.messages),
  };
}
