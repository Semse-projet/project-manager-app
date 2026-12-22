import { z } from "zod";

export const PROMETEO_CONVERSATION_TITLE_MAX = 80;
export const PROMETEO_CONVERSATION_LIST_LIMIT = 50;
export const PROMETEO_CONVERSATION_MESSAGE_MAX = 80;
export const PROMETEO_CONVERSATION_CONTENT_MAX = 20_000;
export const PROMETEO_CONVERSATION_SEARCH_MAX = 80;

export const prometeoConversationMessageSchema = z.object({
  id: z.string().trim().min(1),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  at: z.number().int().nonnegative(),
  attachments: z.array(z.object({
    name: z.string().optional(),
    type: z.string().optional(),
  })).optional(),
});

export const prometeoConversationSummarySchema = z.object({
  id: z.string().trim().min(1),
  title: z.string(),
  projectId: z.string().nullable(),
  updatedAt: z.string(),
  createdAt: z.string(),
});

export const prometeoConversationDetailSchema = prometeoConversationSummarySchema.extend({
  messages: z.array(prometeoConversationMessageSchema),
});

export const prometeoConversationRenameSchema = z.object({
  title: z.string().trim().min(1).max(PROMETEO_CONVERSATION_TITLE_MAX),
});

export type PrometeoConversationMessage = z.infer<typeof prometeoConversationMessageSchema>;
export type PrometeoConversationSummary = z.infer<typeof prometeoConversationSummarySchema>;
export type PrometeoConversationDetail = z.infer<typeof prometeoConversationDetailSchema>;
