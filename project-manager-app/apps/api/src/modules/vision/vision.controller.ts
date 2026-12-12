import { Controller, Post, Get, Body, Param, Query, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { VisionService } from "./vision.service.js";
import { AnalyzeEvidenceDto, BlueprintDto, PerspectiveCorrectionDto, BinarizeDto, AreaEstimateDto, ConsistencyCheckDto, ConsistencyByIdsDto, TimelineDto, SafetyCheckDto, ReferenceMatchDto, TradeDetectionDto, BatchAnalyzeDto, BatchByIdsDto, DetectMaterialDto, ClassifySpaceDto, AnalyzePortfolioDto } from "./dto/index.js";
import { ok } from "../../common/api-response.js";
import { RequirePermissions } from "../../common/permissions.decorator.js";
import { resolveRequestId } from "../../common/request-id.js";
import { resolveRequestContext } from "../../common/request-context.js";
import { VisionAccessPolicy } from "./vision-access.policy.js";
import { RateLimitTier } from "../../common/rate-limit-tiers.js";

@Controller("v1/vision")
@RequirePermissions("vision:read")
export class VisionController {
  constructor(
    private readonly visionService: VisionService,
    private readonly access: VisionAccessPolicy,
  ) {}

  private actor(req: FastifyRequest) {
    return resolveRequestContext(req as Parameters<typeof resolveRequestContext>[0]);
  }

  @Post("analyze")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async analyze(
    @Req() req: FastifyRequest,
    @Body() dto: AnalyzeEvidenceDto
  ) {
    const a = this.actor(req);
    await this.access.assertEvidence(a, [dto.evidenceId]);
    await this.access.assertContext(a, dto);
        const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.runAnalysis(dto);
    return ok(requestId, result);
  }

  @Get("evidence/:evidenceId")
  async getAnalysis(
    @Req() req: FastifyRequest,
    @Param("evidenceId") evidenceId: string
  ) {
    await this.access.assertEvidence(this.actor(req), [evidenceId]);
        const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.getAnalysis(evidenceId);
    return ok(requestId, result);
  }

  @Get("job/:jobId")
  async getByJob(
    @Req() req: FastifyRequest,
    @Param("jobId") jobId: string
  ) {
    await this.access.assertJob(this.actor(req), jobId);
        const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.getByJob(jobId);
    return ok(requestId, result);
  }

  @Get("milestone/:milestoneId")
  async getByMilestone(
    @Req() req: FastifyRequest,
    @Param("milestoneId") milestoneId: string
  ) {
    await this.access.assertMilestone(this.actor(req), milestoneId);
        const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.getByMilestone(milestoneId);
    return ok(requestId, result);
  }

  @Post("analyze-by-evidence/:evidenceId")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async analyzeByEvidenceId(
    @Req() req: FastifyRequest,
    @Param("evidenceId") evidenceId: string
  ) {
    await this.access.assertEvidence(this.actor(req), [evidenceId]);
        const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.analyzeByEvidenceId(evidenceId);
    return ok(requestId, result);
  }

  @Post("blueprint")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async blueprint(
    @Req() req: FastifyRequest,
    @Body() dto: BlueprintDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.analyzeBlueprint(dto.imageUrl, dto.trade);
    return ok(requestId, result);
  }

  @Post("perspective-correct")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async perspectiveCorrect(
    @Req() req: FastifyRequest,
    @Body() dto: PerspectiveCorrectionDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.correctPerspective(dto.imageUrl, dto.returnBase64);
    return ok(requestId, result);
  }

  @Post("document-binarize")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async documentBinarize(
    @Req() req: FastifyRequest,
    @Body() dto: BinarizeDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.binarizeDocument(dto.imageUrl);
    return ok(requestId, result);
  }

  @Post("progress-timeline")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async progressTimeline(
    @Req() req: FastifyRequest,
    @Body() dto: TimelineDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.buildTimeline(dto.imageUrls, dto.labels, dto.fps, dto.outputWidth, dto.outputHeight);
    return ok(requestId, result);
  }

  @Post("safety-check")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async safetyCheck(
    @Req() req: FastifyRequest,
    @Body() dto: SafetyCheckDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.checkSafety(dto.imageUrl, dto.trade);
    return ok(requestId, result);
  }

  @Post("match-reference")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async matchReference(
    @Req() req: FastifyRequest,
    @Body() dto: ReferenceMatchDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.matchReference(dto.deliveredImageUrl, dto.referenceImageUrl);
    return ok(requestId, result);
  }

  @Post("detect-trade")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async detectTrade(
    @Req() req: FastifyRequest,
    @Body() dto: TradeDetectionDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.detectTrade(dto.imageUrl, dto.expectedTrade);
    return ok(requestId, result);
  }

  @Post("estimate-area")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async estimateArea(
    @Req() req: FastifyRequest,
    @Body() dto: AreaEstimateDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.estimateArea(dto.imageUrl, dto.expectedAreaM2);
    return ok(requestId, result);
  }

  @Post("check-consistency")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async checkConsistency(
    @Req() req: FastifyRequest,
    @Body() dto: ConsistencyCheckDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.checkConsistency(dto.imageUrls);
    return ok(requestId, result);
  }

  @Post("consistency-by-ids")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async consistencyByIds(
    @Req() req: FastifyRequest,
    @Body() dto: ConsistencyByIdsDto
  ) {
    await this.access.assertEvidence(this.actor(req), dto.evidenceIds);
        const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.checkConsistencyByIds(dto.evidenceIds);
    return ok(requestId, result);
  }

  @Post("batch")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async batch(
    @Req() req: FastifyRequest,
    @Body() dto: BatchAnalyzeDto
  ) {
    const a = this.actor(req);
    await this.access.assertEvidence(a, dto.items.map((i) => i.evidenceId));
    await this.access.assertContext(a, dto);
    for (const item of dto.items) await this.access.assertContext(a, item);
        const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.runBatchAnalysis(dto.items, dto.jobId, dto.milestoneId);
    return ok(requestId, result);
  }

  @Post("batch-by-ids")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async batchByIds(
    @Req() req: FastifyRequest,
    @Body() dto: BatchByIdsDto
  ) {
    const a = this.actor(req);
    await this.access.assertEvidence(a, dto.evidenceIds);
    await this.access.assertContext(a, dto);
        const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.runBatchByIds(dto.evidenceIds, dto.jobId, dto.milestoneId);
    return ok(requestId, result);
  }

  @Post("detect-material")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async detectMaterial(
    @Req() req: FastifyRequest,
    @Body() dto: DetectMaterialDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.detectMaterial(dto.imageUrl, dto.expectedMaterial, dto.enrich ?? true);
    return ok(requestId, result);
  }

  @Post("classify-space")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async classifySpace(
    @Req() req: FastifyRequest,
    @Body() dto: ClassifySpaceDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.classifySpace(dto.imageUrl, dto.enrich ?? true);
    return ok(requestId, result);
  }

  @Post("analyze-portfolio")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async analyzePortfolio(
    @Req() req: FastifyRequest,
    @Body() dto: AnalyzePortfolioDto
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.analyzePortfolio(dto.imageUrl, dto.imageHash, dto.enrich ?? true);
    return ok(requestId, result);
  }

  @Post("safety-check-enriched")
  @RateLimitTier("ai")
  @RequirePermissions("vision:run")
  async safetyCheckEnriched(
    @Req() req: FastifyRequest,
    @Body() dto: { imageUrl: string; trade?: string }
  ) {
    const requestId = resolveRequestId(req.headers ?? {});
    const result = await this.visionService.checkSafetyEnriched(dto.imageUrl, dto.trade);
    return ok(requestId, result);
  }

  @Get("job/:jobId/timeline")
  async jobTimeline(
    @Req() req: FastifyRequest,
    @Param("jobId") jobId: string,
    @Query("fps") fps?: string,
  ) {
    await this.access.assertJob(this.actor(req), jobId);
        const requestId = resolveRequestId(req.headers ?? {});
    const parsedFps = fps ? parseInt(fps, 10) : 2;
    const fpsValue = Number.isFinite(parsedFps) && parsedFps > 0 ? parsedFps : 2;
    const result = await this.visionService.buildJobTimeline(jobId, fpsValue);
    return ok(requestId, result);
  }
}
