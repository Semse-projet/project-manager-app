import { Injectable, Logger, BadRequestException } from "@nestjs/common";
import { EvidenceGatewayRepository } from "./evidence-gateway.repository.js";
import { SseEventBusService } from "../../infrastructure/sse/sse-event-bus.service.js";
import { VisionService } from "../vision/vision.service.js";
import { StorageService } from "../../infrastructure/storage/storage.service.js";
import { EvidenceService } from "../evidence/evidence.service.js";
import { EvidenceRepository } from "../evidence/evidence.repository.js";
import { PaymentGovernanceService } from "../payments/payment-governance.service.js";
import type { ProjectActor } from "../projects/projects.policy.js";

export interface EvidenceUploadRequest {
  orgId: string;
  userId: string;
  roles: string[];
  requestId: string;
  tenantId: string;
  projectId: string;
  milestoneId?: string;
  uploadedById: string;
  kind: "PHOTO" | "VIDEO" | "DOCUMENT";
  bucketKey: string;
  metadataJson?: Record<string, unknown>;
}

export interface ValidationScore {
  overall: number;
  qualityScore: number;
  completenessScore: number;
  relevanceScore: number;
  status: "passed" | "failed" | "manual_review";
  feedback: string;
}

@Injectable()
export class EvidenceGatewayService {
  private readonly logger = new Logger(EvidenceGatewayService.name);

  constructor(
    private readonly repository: EvidenceGatewayRepository,
    private readonly visionService: VisionService,
    private readonly storageService: StorageService,
    private readonly evidence: EvidenceService,
    private readonly canonicalRepository: EvidenceRepository,
    private readonly governance: PaymentGovernanceService,
    private readonly sseBus?: SseEventBusService,
  ) {}

  async uploadEvidence(
    request: EvidenceUploadRequest,
  ): Promise<{ evidenceId: string; status: string }> {
    try {
      if (!request.projectId || !request.uploadedById) {
        throw new BadRequestException("Missing required fields");
      }

      // Create evidence record
      if (!["PHOTO", "VIDEO", "DOCUMENT"].includes(request.kind)) throw new BadRequestException("Invalid evidence kind");
      const evidence = await this.evidence.register({
        orgId: request.orgId, userId: request.userId, roles: request.roles, requestId: request.requestId,
        tenantId: request.tenantId,
        projectId: request.projectId,
        milestoneId: request.milestoneId,
        kind: request.kind,
        key: request.bucketKey,
        metadataJson: request.metadataJson,
      });

      // Log event
      await this.repository.logValidationEvent(
        request.projectId,
        evidence.id,
        "evidence_uploaded",
        { kind: request.kind, bucketKey: request.bucketKey },
      );

      // Emit initial SSE event
      if (this.sseBus) {
        this.sseBus.emit(`project:${request.projectId}`, "evidence.uploaded", {
          evidenceId: evidence.id,
          projectId: request.projectId,
          status: "pending_validation",
          timestamp: new Date().toISOString(),
        });
      }

      return {
        evidenceId: evidence.id,
        status: "pending_validation",
      };
    } catch (error) {
      this.logger.error(
        `Upload failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  async validateEvidenceAsync(
    evidenceId: string,
    projectId: string,
    actor: ProjectActor,
  ): Promise<void> {
    await this.evidence.detail({ ...actor, evidenceId });
    await this.authorizeProject(projectId, actor);
    try {
      // Emit validation started
      if (this.sseBus) {
        this.sseBus.emit(`project:${projectId}`, "evidence.validating", {
          evidenceId,
          projectId,
          progress: 10,
          message: "Starting validation...",
        });
      }

      // Get evidence
      const evidence = await this.repository.getEvidence(evidenceId);
      if (!evidence || evidence.projectId !== projectId || evidence.tenantId !== actor.tenantId) {
        throw new Error(`Evidence ${evidenceId} not found`);
      }

      // Simulate quality assessment
      const qualityScore = await this.assessQuality(evidence);

      // Update validation progress
      if (this.sseBus) {
        this.sseBus.emit(`project:${projectId}`, "evidence.validating", {
          evidenceId,
          projectId,
          progress: 50,
          message: "Assessing quality...",
          qualityScore,
        });
      }

      // Score against requirements
      const score = await this.scoreAgainstRequirements(evidence);

      // Update validation progress
      if (this.sseBus) {
        this.sseBus.emit(`project:${projectId}`, "evidence.validating", {
          evidenceId,
          projectId,
          progress: 80,
          message: "Scoring against requirements...",
          score,
        });
      }

      // Determine validation status — use the 3-band status already computed by
      // scoreAgainstRequirements (passed/manual_review/failed) instead of recomputing
      // a hard binary cutoff here, which used to silently collapse the "manual review"
      // band into "failed".
      const status = score.status;

      // Update evidence with validation result
      await this.repository.updateEvidenceValidation(evidenceId, {
        evidenceId,
        projectId,
        validationStatus: status,
        aiQualityScore: score.overall,
        validatedAt: new Date(),
        feedback: score.feedback,
      });

      // Log validation result
      await this.repository.logValidationEvent(
        projectId,
        evidenceId,
        `evidence_${status}`,
        { score: score.overall, feedback: score.feedback },
      );

      // Emit completion
      if (this.sseBus) {
        this.sseBus.emit(`project:${projectId}`, "evidence.validated", {
          evidenceId,
          projectId,
          status,
          score: score.overall,
          feedback: score.feedback,
          timestamp: new Date().toISOString(),
        });
      }
    } catch (error) {
      this.logger.error(
        `Validation failed: ${error instanceof Error ? error.message : String(error)}`,
      );

      // Emit error
      if (this.sseBus) {
        this.sseBus.emit(`project:${projectId}`, "evidence.validation_error", {
          evidenceId,
          projectId,
          error: error instanceof Error ? error.message : String(error),
        });
      }

      throw error;
    }
  }

  async getMilestoneValidationStatus(
    projectId: string,
    milestoneId: string,
    actor: ProjectActor,
  ) {
    await this.authorizeProject(projectId, actor, milestoneId);
    const readiness = await this.governance.evaluate(milestoneId, actor.tenantId);
    try {
      const status = await this.repository.getMilestoneEvidenceValidationStatus(
        projectId,
        milestoneId,
      );

      return {
        projectId,
        milestoneId,
        evidenceCount: status.total,
        passedCount: status.passed,
        failedCount: status.failed,
        pendingCount: status.pending,
        manualReviewCount: status.manualReview,
        averageScore: status.avgScore,
        isValidationComplete: status.isComplete,
        isReadyForPayment: readiness.canRelease,
        blockers: readiness.blockers,
        readinessPercentage: Math.round(
          (status.passed / Math.max(status.total, 1)) * 100,
        ),
      };
    } catch (error) {
      this.logger.error(
        `Status check failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }

  async authorizeProject(projectId: string, actor: ProjectActor, milestoneId?: string) {
    await this.canonicalRepository.assertProjectReadable({ ...actor, projectId, milestoneId });
  }

  async authorizeUpload(projectId: string, actor: ProjectActor & { requestId: string }, milestoneId?: string) {
    await this.canonicalRepository.assertProjectWritable({ ...actor, projectId, milestoneId });
  }

  validationEvents(projectId: string) {
    return this.sseBus?.on(`project:${projectId}`);
  }

  async getFailedEvidence(projectId: string, actor: ProjectActor) {
    await this.authorizeProject(projectId, actor);
    return this.repository.getProjectEvidenceByStatus(projectId, "failed");
  }

  async getPendingEvidence(projectId: string, actor: ProjectActor) {
    await this.authorizeProject(projectId, actor);
    return this.repository.getProjectEvidenceByStatus(projectId, "pending");
  }

  async getPassedEvidence(projectId: string, actor: ProjectActor) {
    await this.authorizeProject(projectId, actor);
    return this.repository.getProjectEvidenceByStatus(projectId, "passed");
  }

  private async assessQuality(evidence: any): Promise<number> {
    try {
      if (evidence.kind !== "PHOTO" && evidence.kind !== "VIDEO") {
        return 0.70; // Non-image/video default
      }

      // Execute OpenCV real-time visual assessment through our Vision module
      const imageUrl = evidence.bucketKey
        ? this.storageService.publicUrl(evidence.bucketKey)
        : `mock://evidence/${evidence.id}`;
      const analysis = await this.visionService.runAnalysis({
        evidenceId: evidence.id,
        imageUrl,
        jobId: evidence.metadataJson?.jobId as string || undefined,
        milestoneId: evidence.milestoneId || undefined,
      });

      return analysis.qualityScore ?? 0.5;
    } catch (error) {
      this.logger.error(`Vision analysis failed inside gateway: ${error instanceof Error ? error.message : String(error)}`);
      return 0.5; // Fallback to basic score on failure
    }
  }

  private async scoreAgainstRequirements(evidence: any): Promise<ValidationScore> {
    const qualityScore = await this.assessQuality(evidence);

    // Check if there is a suspected duplicate or critical warning from OpenCV
    let duplicateRisk = 0.0;
    try {
      const analysis = await this.visionService.getAnalysis(evidence.id);
      duplicateRisk = analysis.duplicateRisk ?? 0.0;
    } catch {
      // Ignore if not analyzed yet
    }

    const completenessScore = 0.8;
    const relevanceScore = evidence.milestoneId ? 0.85 : 0.65;

    // Reference similarity: if the milestone has a referenceImageUrl in its checklistSchema,
    // compare the delivered photo against it and blend the score (×0.3 weight).
    let referenceSimilarity: number | null = null;
    const checklistSchema = evidence.milestone?.checklistSchema as Record<string, unknown> | null | undefined;
    const referenceImageUrl = typeof checklistSchema?.referenceImageUrl === "string" ? checklistSchema.referenceImageUrl : null;
    if (referenceImageUrl && (evidence.kind === "PHOTO" || evidence.kind === "VIDEO")) {
      try {
        const imageUrl = evidence.bucketKey
          ? this.storageService.publicUrl(evidence.bucketKey)
          : `mock://evidence/${evidence.id}`;
        const matchResult = await this.visionService.matchReference(imageUrl, referenceImageUrl);
        referenceSimilarity = typeof matchResult?.similarityScore === "number" ? matchResult.similarityScore : null;
      } catch (err) {
        this.logger.warn(`Reference match failed for evidence ${evidence.id as string}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Compute overall score — weights shift when reference similarity is available
    let overall: number;
    if (duplicateRisk >= 0.85) {
      overall = 0.0;
    } else if (referenceSimilarity !== null) {
      overall = qualityScore * 0.4 + completenessScore * 0.2 + relevanceScore * 0.1 + referenceSimilarity * 0.3;
    } else {
      overall = qualityScore * 0.5 + completenessScore * 0.3 + relevanceScore * 0.2;
    }

    const status = overall >= 0.65 ? "passed" : overall >= 0.5 ? "manual_review" : "failed";

    const feedbackParts: string[] = [];
    if (duplicateRisk >= 0.85) feedbackParts.push("CRITICAL: Suspected image duplication / fraud detected");
    else if (referenceSimilarity !== null) feedbackParts.push(`Reference similarity: ${Math.round(referenceSimilarity * 100)}%`);
    if (feedbackParts.length === 0) {
      feedbackParts.push(overall >= 0.75 ? "Evidence quality is excellent" : overall >= 0.65 ? "Evidence quality is acceptable" : "Evidence quality needs improvement");
    }

    return {
      overall: Math.min(overall, 1.0),
      qualityScore,
      completenessScore,
      relevanceScore,
      status,
      feedback: feedbackParts.join(" | "),
    };
  }
}
