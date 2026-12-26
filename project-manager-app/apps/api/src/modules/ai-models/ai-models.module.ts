import { PrometeoPilotChatGuard } from "./prometeo-pilot-chat.guard.js";
import { forwardRef, Module } from "@nestjs/common";
import { LLMModule } from "../../infrastructure/llm/llm.module.js";
import { PrismaModule } from "../../infrastructure/prisma/prisma.module.js";
import { FinanceModule } from "../finance/finance.module.js";
import { IntelligenceModule } from "../intelligence/intelligence.module.js";
import { PrometeoModule } from "../prometeo/prometeo.module.js";
import { AiModelGatewayService } from "./gateway/ai-model-gateway.service.js";
import { AiInteractionLoggerService } from "./logging/ai-interaction-logger.service.js";
import { AiMissionIncidentService } from "./logging/ai-mission-incident.service.js";
import { AiPricingCatalogController } from "./pricing/ai-pricing-catalog.controller.js";
import { AiPricingCatalogService } from "./pricing/ai-pricing-catalog.service.js";
import { OPERATIONAL_CONTEXT_SERVICE } from "./context/operational-context.token.js";
import { AiModelRouterService } from "./router/ai-model-router.service.js";
import { AiModelsController } from "./ai-models.controller.js";
import { ChatActionsService } from "./chat-actions/chat-actions.service.js";
import { ChatEvidenceChatService } from "./chat-evidence/chat-evidence-chat.service.js";
import { PrometeoFeedbackService } from "./feedback/prometeo-feedback.service.js";
import { PrometeoMemoryService } from "./memory/prometeo-memory.service.js";
import { PrometeoConversationService } from "./conversations/prometeo-conversation.service.js";
import { ChatEvidenceService } from "./chat-evidence/chat-evidence.service.js";
import { OperationalContextService } from "./context/operational-context.service.js";
import { PrometeoOrchestratorService } from "./orchestrator/prometeo-orchestrator.service.js";
import { SkillsModule } from "../skills/skills.module.js";
import { StorageModule } from "../../infrastructure/storage/storage.module.js";
import { DecisionLayerModule } from "./decision/decision-layer.module.js";
import { TechnicalDrawingChatService } from "./technical-drawing/technical-drawing-chat.service.js";

@Module({
  imports: [LLMModule, PrismaModule, forwardRef(() => FinanceModule), forwardRef(() => IntelligenceModule), SkillsModule, forwardRef(() => PrometeoModule), DecisionLayerModule, StorageModule],
  controllers: [AiModelsController, AiPricingCatalogController],
  providers: [
    PrometeoPilotChatGuard,
    AiModelRouterService,
    AiModelGatewayService,
    AiInteractionLoggerService,
    AiMissionIncidentService,
    AiPricingCatalogService,
    OperationalContextService,
    { provide: OPERATIONAL_CONTEXT_SERVICE, useExisting: OperationalContextService },
    PrometeoOrchestratorService,
    ChatActionsService,
    ChatEvidenceService,
    ChatEvidenceChatService,
    PrometeoFeedbackService,
    PrometeoMemoryService,
    PrometeoConversationService,
    TechnicalDrawingChatService,
  ],
  exports: [
    AiModelGatewayService,
    AiModelRouterService,
    AiInteractionLoggerService,
    AiMissionIncidentService,
    AiPricingCatalogService,
    OperationalContextService,
    OPERATIONAL_CONTEXT_SERVICE,
    PrometeoOrchestratorService,
  ],
})
export class AiModelsModule {}
