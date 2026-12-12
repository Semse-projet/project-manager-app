import { Module } from "@nestjs/common";
import { AdminModule } from "../admin/admin.module.js";
import { AiModelsModule } from "../ai-models/ai-models.module.js";
import { LaborEngineController } from "./labor-engine.controller.js";
import { LaborEngineRepository } from "./labor-engine.repository.js";
import { LaborEngineService } from "./labor-engine.service.js";
import { LaborChatService } from "./labor-chat.service.js";
import { MyLaborCorrectionsController, OrgLaborController } from "./labor-policy.controller.js";
import { LaborPolicyService } from "./labor-policy.service.js";
import { EmailService } from "../../infrastructure/email/email.service.js";
import {
  OrgOwnerReviewController,
  OwnerReferralController,
  OwnerReviewLinkController,
  OwnerReviewSchedulerController,
} from "./owner-review/owner-review.controller.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { OwnerReviewRepository } from "./owner-review/owner-review.repository.js";
import { OwnerReviewService } from "./owner-review/owner-review.service.js";

@Module({
  imports: [AiModelsModule, AdminModule, NotificationsModule],
  controllers: [LaborEngineController, OrgLaborController, MyLaborCorrectionsController, OrgOwnerReviewController, OwnerReviewLinkController, OwnerReferralController, OwnerReviewSchedulerController],
  providers: [LaborEngineRepository, LaborEngineService, LaborChatService, LaborPolicyService, OwnerReviewRepository, OwnerReviewService, EmailService],
  exports: [LaborEngineService],
})
export class LaborEngineModule {}
