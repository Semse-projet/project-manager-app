import { Module } from "@nestjs/common";
import { LaborTimeModule } from "./labor-time.module.js";
import { AiModelsModule } from "../ai-models/ai-models.module.js";
import { LaborEngineController } from "./labor-engine.controller.js";
import { LaborChatService } from "./labor-chat.service.js";

@Module({
  imports: [AiModelsModule, LaborTimeModule],
  controllers: [LaborEngineController],
  providers: [LaborChatService],
  exports: [LaborTimeModule],
})
export class LaborEngineModule {}
