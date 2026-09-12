import type { AiGenerateRequest } from "./dto/ai-generate-request.dto.js";

/** Policy must survive both model selection and provider fallback. */
export function requiresLocalProvider(request: Pick<AiGenerateRequest, "privacyLevel">): boolean {
  return request.privacyLevel === "local_only" || request.privacyLevel === "sensitive" || request.privacyLevel === "restricted";
}
