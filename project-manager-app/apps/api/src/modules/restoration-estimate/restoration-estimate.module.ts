import { Module } from "@nestjs/common";
import { StorageModule } from "../../infrastructure/storage/storage.module.js";
import { BuildOpsModule } from "../buildops/buildops.module.js";
import { EvidenceModule } from "../evidence/evidence.module.js";
import { RestorationEstimateController } from "./restoration-estimate.controller.js";

/** Separate from ToolsModule on purpose: EvidenceModule already reaches ToolsModule, so importing it there would be a cycle. */
@Module({ imports: [EvidenceModule, BuildOpsModule, StorageModule], controllers: [RestorationEstimateController] })
export class RestorationEstimateModule {}
