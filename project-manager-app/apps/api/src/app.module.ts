import path from "node:path";
import { fileURLToPath } from "node:url";
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";
import { HealthController } from "./modules/health/health.controller.js";
import { ForgeModule } from "./modules/forge/forge.module.js";
import { AuthGuard } from "./common/auth.guard.js";
import { TenantCapabilityGuard } from "./common/tenant-capability.guard.js";
import { RbacGuard } from "./common/rbac.guard.js";
import { SemseThrottlerGuard } from "./common/semse-throttler.guard.js";
import { createThrottlerStorage } from "./common/redis-throttler.storage.js";
import { buildThrottlerOptions } from "./common/rate-limit-tiers.js";
import { validateApiEnv } from "./config/env.schema.js";
import { ReadinessService } from "./modules/health/readiness.service.js";
import { AuthModule } from "./modules/auth/auth.module.js";
import { AgentsModule } from "./modules/agents/agents.module.js";
import { PrismaModule } from "./infrastructure/prisma/prisma.module.js";
import { BidsModule } from "./modules/bids/bids.module.js";
import { ContractsModule } from "./modules/contracts/contracts.module.js";
import { CapabilityRegistryModule } from "./modules/capability-registry/capability-registry.module.js";
import { DisputesModule } from "./modules/disputes/disputes.module.js";
import { EvidenceModule } from "./modules/evidence/evidence.module.js";
import { JobsModule } from "./modules/jobs/jobs.module.js";
import { DailyReportsModule } from "./modules/daily-reports/daily-reports.module.js";
import { GeofenceModule } from "./modules/geofence/geofence.module.js";
import { MilestonesModule } from "./modules/milestones/milestones.module.js";
import { OpsModule } from "./modules/ops/ops.module.js";
import { PaymentsModule } from "./modules/payments/payments.module.js";
import { ProjectsModule } from "./modules/projects/projects.module.js";
import { ReservationsModule } from "./modules/reservations/reservations.module.js";
import { ProfessionalSkillsModule } from "./modules/professional-skills/professional-skills.module.js";
import { TrustModule } from "./modules/trust/trust.module.js";
import { FieldOpsModule } from "./modules/field-ops/field-ops.module.js";
import { LaborEngineModule } from "./modules/labor-engine/labor-engine.module.js";
import { PushNotificationsModule } from "./modules/push-notifications/push-notifications.module.js";
import { AgroModule } from "./modules/agro/agro.module.js";
import { DemoModule } from "./modules/demo/demo.module.js";
import { DomainEventsModule } from "./modules/domain-events/domain-events.module.js";
import { OrganizationsModule } from "./modules/organizations/organizations.module.js";
import { RatingsModule } from "./modules/ratings/ratings.module.js";
import { UsersModule } from "./modules/users/users.module.js";
import { AutonomyModule } from "./modules/autonomy/autonomy.module.js";
import { AnatomyModule } from "./modules/anatomy/anatomy.module.js";
import { RepoKnowledgeModule } from "./modules/repo-knowledge/repo-knowledge.module.js";
import { RuntimeKnowledgeModule } from "./modules/runtime-knowledge/runtime-knowledge.module.js";
import { KnowledgeModule } from "./modules/knowledge/knowledge.module.js";
import { MatchingModule } from "./modules/matching/matching.module.js";
import { TasksModule } from "./modules/tasks/tasks.module.js";
import { IncidentsModule } from "./modules/incidents/incidents.module.js";
import { MaterialsModule } from "./modules/materials/materials.module.js";
import { TravelModule } from "./modules/travel/travel.module.js";
import { DeveloperRuntimeModule } from "./modules/developer-runtime/developer-runtime.module.js";
import { NotificationsModule } from "./modules/notifications/notifications.module.js";
import { MarketplaceModule } from "./modules/marketplace/marketplace.module.js";
import { SemseAgentsModule } from "./modules/semse-agents/semse-agents.module.js";
import { PrometeoModule } from "./modules/prometeo/prometeo.module.js";
import { WorkspaceModule } from "./modules/workspace/workspace.module.js";
import { OrchestrationModule } from "./modules/orchestration/orchestration.module.js";
import { PrometeoCopilotModule } from "./modules/prometeo-copilot/prometeo-copilot.module.js";
import { AiModelsModule } from "./modules/ai-models/ai-models.module.js";
import { StorageModule } from "./infrastructure/storage/storage.module.js";
import { SseInfraModule } from "./infrastructure/sse/sse-infra.module.js";
import { SseModule } from "./infrastructure/sse/sse.module.js";
import { FinanceModule } from "./modules/finance/finance.module.js";
import { IntelligenceModule } from "./modules/intelligence/intelligence.module.js";
import { PdfModule } from "./common/pdf/pdf.module.js";
import { ContractorModule } from "./modules/contractor/contractor.module.js";
import { AssistantModule } from "./modules/assistant/assistant.module.js";
import { ToolsModule } from "./modules/tools/tools.module.js";
import { RestorationEstimateModule } from "./modules/restoration-estimate/restoration-estimate.module.js";
import { BuildOpsModule } from "./modules/buildops/buildops.module.js";
import { OriginatorModule } from "./modules/originator/originator.module.js";
import { ContributorProgramModule } from "./modules/contributor-program/contributor-program.module.js";
import { SmartIntakeModule } from "./modules/smart-intake/smart-intake.module.js";
import { IntakeOperationsBridgeModule } from "./modules/intake-operations-bridge/intake-operations-bridge.module.js";
import { ChangeOrdersModule } from "./modules/change-orders/change-orders.module.js";
import { OperationalIntelligenceModule } from "./modules/operational-intelligence/operational-intelligence.module.js";
import { ProductIntelligenceModule } from "./modules/product-intelligence/product-intelligence.module.js";
import { CommunicationsModule } from "./modules/communications/communications.module.js";
import { PricingModule } from "./modules/pricing/pricing.module.js";
import { DidModule } from "./modules/did/did.module.js";
import { GovernanceModule } from "./modules/governance/governance.module.js";
import { PaymentGovernanceModule } from "./modules/payment-governance/payment-governance.module.js";
import { EvidenceGatewayModule } from "./modules/evidence-gateway/evidence-gateway.module.js";
import { WorkerVerificationModule } from "./modules/worker-verification/worker-verification.module.js";
import { BrowserAgentModule } from "./modules/browser-agent/browser-agent.module.js";
import { VisionModule } from "./modules/vision/vision.module.js";
import { SatellitesModule } from "./modules/satellites/satellites.module.js";
import { AdminModule } from "./modules/admin/admin.module.js";
import { LiensModule } from "./modules/liens/liens.module.js";
import { WeatherModule } from "./modules/weather/weather.module.js";
import { LiveSessionsModule } from "./modules/live-sessions/live-sessions.module.js";

const appDir = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(appDir, "..");
const repoRoot = path.resolve(apiDir, "..", "..");

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        path.resolve(apiDir, ".env"),          // apps/api/.env  (API-level — LLM keys, ports, etc.)
        path.resolve(repoRoot, "packages/db/.env"),  // packages/db/.env (DATABASE_URL)
      ],
      validate: validateApiEnv
    }),
    // Audit M5: counters shared across replicas via Redis when REDIS_URL is set.
    // SEC-04: global per-identity throttler + per-organization throttler for
    // the tiers declared with @RateLimitTier (common/rate-limit-tiers.ts).
    ThrottlerModule.forRoot(buildThrottlerOptions(createThrottlerStorage())),
    PrismaModule,
    PdfModule,
    SseInfraModule,
    AuthModule,
    ForgeModule,
    AgentsModule,
    DomainEventsModule,
    JobsModule,
    ContractsModule,
    BidsModule,
    CapabilityRegistryModule,
    DisputesModule,
    EvidenceModule,
    DailyReportsModule,
    GeofenceModule,
    MilestonesModule,
    OpsModule,
    ProjectsModule,
    PaymentsModule,
    ReservationsModule,
    ProfessionalSkillsModule,
    TrustModule,
    FieldOpsModule,
    LaborEngineModule,
    PushNotificationsModule,
    AgroModule,
    DemoModule,
    OrganizationsModule,
    RatingsModule,
    UsersModule,
    AutonomyModule,
    AnatomyModule,
    RepoKnowledgeModule,
    RuntimeKnowledgeModule,
    KnowledgeModule,
    MatchingModule,
    TasksModule,
    IncidentsModule,
    MaterialsModule,
    TravelModule,
    DeveloperRuntimeModule,
    NotificationsModule,
    MarketplaceModule,
    SemseAgentsModule,
    PrometeoModule,
    WorkspaceModule,
    OrchestrationModule,
    PrometeoCopilotModule,
    AiModelsModule,
    StorageModule,
    SseModule,
    FinanceModule,
    IntelligenceModule,
    ContractorModule,
    AssistantModule,
    ToolsModule,
    RestorationEstimateModule,
    BuildOpsModule,
    OriginatorModule,
    ContributorProgramModule,
    SmartIntakeModule,
    IntakeOperationsBridgeModule,
    ChangeOrdersModule,
    OperationalIntelligenceModule,
    ProductIntelligenceModule,
    CommunicationsModule,
    PricingModule,
    DidModule,
    GovernanceModule,
    PaymentGovernanceModule,
    EvidenceGatewayModule,
    WorkerVerificationModule,
    BrowserAgentModule,
    VisionModule,
    SatellitesModule,
    AdminModule,
    LiensModule,
    WeatherModule,
    LiveSessionsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: SemseThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RbacGuard },
    // T-02: solo deniega; sin efecto si SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS está vacía.
    { provide: APP_GUARD, useClass: TenantCapabilityGuard },
    ReadinessService
  ]
})
export class AppModule {}
