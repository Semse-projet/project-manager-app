import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../infrastructure/prisma/prisma.service.js";
import type { SemseToolResult } from "../../../../../packages/tools/dist/index.js";
import { ToolsService } from "./tools.service.js";
import { resolveApprovalFlags, summarizeGuard } from "./approval-flags.js";

type AlgorithmRunContext = {
  tenantId?: string;
  userId?: string;
  jobId?: string;
  buildOpsProjectId?: string;
};

@Injectable()
export class AlgorithmRunService {
  private readonly logger = new Logger(AlgorithmRunService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly toolsService: ToolsService,
  ) {}

  /**
   * Persists a tool calculation run for auditing and future analytics.
   * Failures are swallowed — never blocks the tool calculation response.
   */
  async record(
    tool: string,
    input: Record<string, unknown>,
    result: SemseToolResult,
    context?: AlgorithmRunContext,
  ): Promise<void> {
    try {
      const extended = result as SemseToolResult & {
        confidenceScore?: { score: number };
        readinessScore?:  { score: number };
        disputeRisk?:     { score: number };
        priceBands?:      { low: number; mid: number; high: number };
        safeToProceed?:   { canPublish: boolean; canCreateBuildOpsPlan: boolean; canCreateContract: boolean };
        algorithmTrace?:  { algorithmVersion?: string };
      };

      const flags = resolveApprovalFlags(result as Parameters<typeof resolveApprovalFlags>[0]);
      const guard = summarizeGuard(result as Parameters<typeof summarizeGuard>[0]);

      await this.prisma.algorithmRun.create({
        data: {
          id:                `arn_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
          tenantId:          context?.tenantId ?? null,
          userId:            context?.userId ?? null,
          jobId:             context?.jobId ?? null,
          buildOpsProjectId: context?.buildOpsProjectId ?? null,
          trade:             result.trade,
          toolName:          tool,
          algorithmVersion:  extended.algorithmTrace?.algorithmVersion ?? "unknown-v1.0.0",
          inputJson:         input as Prisma.InputJsonValue,
          outputJson:        {
            toolId:       result.toolId,
            trade:        result.trade,
            projectType:  result.projectType,
            costs:        result.costs,
            risk:         { score: result.risk.score, level: result.risk.level },
            warnings:     result.warnings?.slice(0, 10) ?? [],
            isValid:      result.isValid,
            ...(guard ? { pricingGuard: guard } : {}),
          } as Prisma.InputJsonValue,
          confidenceScore:  extended.confidenceScore?.score ?? null,
          riskScore:        result.risk.score,
          readinessScore:   extended.readinessScore?.score ?? null,
          disputeRiskScore: extended.disputeRisk?.score ?? null,
          priceBandLow:     extended.priceBands ? new Prisma.Decimal(extended.priceBands.low) : null,
          priceBandMid:     extended.priceBands ? new Prisma.Decimal(extended.priceBands.mid) : null,
          priceBandHigh:    extended.priceBands ? new Prisma.Decimal(extended.priceBands.high) : null,
          canPublish:       flags.canPublish,
          canCreateBuildOps: flags.canCreateBuildOps,
          canCreateContract: flags.canCreateContract,
        },
      });
    } catch (error) {
      // Never block the calculation — just log and continue
      this.logger.warn({ tool, error }, "AlgorithmRun record failed — skipping");
    }
  }

  async listByTrade(trade: string, limit = 50) {
    return this.prisma.algorithmRun.findMany({
      where:   { trade },
      orderBy: { createdAt: "desc" },
      take:    Math.min(limit, 200),
      select: {
        id: true, trade: true, toolName: true, algorithmVersion: true,
        riskScore: true, confidenceScore: true, readinessScore: true,
        priceBandMid: true, canPublish: true, createdAt: true,
      },
    });
  }

  async getStats() {
    const [total, byTrade] = await Promise.all([
      this.prisma.algorithmRun.count(),
      this.prisma.algorithmRun.groupBy({
        by: ["trade"],
        _count: { id: true },
        _avg:   { riskScore: true, confidenceScore: true },
      }),
    ]);
    return { total, byTrade };
  }

  async findById(id: string, tenantId?: string) {
    const run = await this.prisma.algorithmRun.findFirst({
      where: { id, ...(tenantId ? { tenantId } : {}) },
    });
    if (!run) throw new NotFoundException(`AlgorithmRun '${id}' not found`);
    return run;
  }

  async replay(input: { id: string; tenantId?: string; userId?: string }) {
    const original = await this.findById(input.id, input.tenantId);

    let replayedResult: SemseToolResult;
    try {
      replayedResult = this.toolsService.calculate({
        tool:  original.toolName,
        input: original.inputJson as Record<string, unknown>,
      });
    } catch (error) {
      throw new BadRequestException(
        `Tool replay failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    await this.record(
      original.toolName,
      original.inputJson as Record<string, unknown>,
      replayedResult,
      {
        tenantId: input.tenantId ?? (original.tenantId ?? undefined),
        userId:   input.userId,
        jobId:    original.jobId ?? undefined,
        buildOpsProjectId: original.buildOpsProjectId ?? undefined,
      },
    );

    return {
      original: {
        id: original.id,
        toolName: original.toolName,
        algorithmVersion: original.algorithmVersion,
        riskScore: original.riskScore,
        confidenceScore: original.confidenceScore,
        priceBandMid: original.priceBandMid,
        createdAt: original.createdAt,
      },
      replayed: replayedResult,
    };
  }
}
