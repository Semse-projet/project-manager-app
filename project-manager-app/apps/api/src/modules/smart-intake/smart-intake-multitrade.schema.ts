import { z } from "zod";

/**
 * Optional structured line items for `POST /v1/intake/analyze`. When present, the response gains an
 * additive `multiTrade` block; when absent, the endpoint behaves exactly as before. Nothing here is
 * persisted: the lines are classified in memory and returned.
 */
export const lineItemSchema = z.object({
  item: z.number().int(),
  page: z.number().int().min(0),
  description: z.string().min(1).max(500),
  quantity: z.number().finite().nullable(),
  unit: z.string().min(1).max(20).nullable(),
  status: z.enum(["included", "excluded", "open"]),
  group: z.string().max(80).optional(),
  source: z.string().max(200).optional(),
});

export const lineItemsSchema = z.array(lineItemSchema).min(1).max(2000);
