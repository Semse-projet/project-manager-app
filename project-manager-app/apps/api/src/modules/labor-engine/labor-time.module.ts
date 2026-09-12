import { Module } from "@nestjs/common";
import { AdminModule } from "../admin/admin.module.js";
import { LaborEngineRepository } from "./labor-engine.repository.js";
import { LaborEngineService } from "./labor-engine.service.js";

/** Canonical time commands, independent of AI and compatibility controllers. */
@Module({
  imports: [AdminModule],
  providers: [LaborEngineRepository, LaborEngineService],
  exports: [LaborEngineService],
})
export class LaborTimeModule {}
