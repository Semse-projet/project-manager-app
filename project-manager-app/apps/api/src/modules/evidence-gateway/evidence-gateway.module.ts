import { Module } from "@nestjs/common";
import { EvidenceGatewayController } from "./evidence-gateway.controller.js";
import { EvidenceGatewayService } from "./evidence-gateway.service.js";
import { EvidenceGatewayRepository } from "./evidence-gateway.repository.js";
import { SseModule } from "../../infrastructure/sse/sse.module.js";
import { VisionModule } from "../vision/vision.module.js";
import { StorageModule } from "../../infrastructure/storage/storage.module.js";
import { EvidenceModule } from "../evidence/evidence.module.js";
import { PaymentsModule } from "../payments/payments.module.js";

@Module({
  imports: [SseModule, VisionModule, StorageModule, EvidenceModule, PaymentsModule],
  controllers: [EvidenceGatewayController],
  providers: [EvidenceGatewayService, EvidenceGatewayRepository],
  exports: [EvidenceGatewayService],
})
export class EvidenceGatewayModule {}
