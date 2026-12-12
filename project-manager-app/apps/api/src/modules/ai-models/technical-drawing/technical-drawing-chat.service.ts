import { Injectable, Logger, Optional } from "@nestjs/common";
import type { PrometeoProposedAction } from "@semse/schemas";
import {
  isTechnicalDrawingAttachment,
  readTechnicalDrawing,
  renderTechnicalDrawingHtml,
  type DrawingLocale,
} from "@semse/shared";
import { StorageService } from "../../../infrastructure/storage/storage.service.js";
import { DocumentParserService } from "../../prometeo/document-parser.service.js";
import { resolvePrometeoLanguage } from "../orchestrator/project-management/project-management.planner.js";

type DrawingAttachment = {
  name?: string;
  mimeType?: string;
  fileId?: string;
  metadata?: Record<string, unknown>;
};

const MAX_PDF_BYTES = 25 * 1024 * 1024;

function metadataText(metadata: Record<string, unknown> | undefined): string {
  if (!metadata) return "";
  return ["extractedText", "ocrText", "text"]
    .map((key) => metadata[key])
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .join("\n")
    .slice(0, 80_000);
}

@Injectable()
export class TechnicalDrawingChatService {
  private readonly logger = new Logger(TechnicalDrawingChatService.name);
  private readonly parser = new DocumentParserService();

  constructor(@Optional() private readonly storage?: StorageService) {}

  async prepare(input: {
    attachments: DrawingAttachment[];
    message: string;
    assistantLanguage?: string | null;
    jobLocation?: string | null;
    jobId?: string | null;
    canSaveBudget: boolean;
  }): Promise<{ html: string; saveAction: PrometeoProposedAction | null } | null> {
    const drawings = input.attachments.filter((attachment) => isTechnicalDrawingAttachment(attachment));
    if (drawings.length === 0) return null;

    const locale = resolvePrometeoLanguage(input.message, input.assistantLanguage) as DrawingLocale;
    const warnings: string[] = [];
    const chunks: string[] = [];
    for (const attachment of drawings) {
      const name = attachment.name ?? "archivo";
      const fromMetadata = metadataText(attachment.metadata);
      if (fromMetadata) chunks.push(`# ${name}\n${fromMetadata}`);
      const mime = (attachment.mimeType ?? "").toLowerCase();
      const isPdf = mime === "application/pdf" || name.toLowerCase().endsWith(".pdf");
      if (!isPdf || !attachment.fileId) continue;
      const parsed = await this.readPdf(attachment.fileId, mime || "application/pdf", name);
      if (parsed.warning) warnings.push(parsed.warning);
      if (parsed.text) chunks.push(`# ${name}\n${parsed.text}`);
      warnings.push(...parsed.warnings);
    }

    let text = chunks.join("\n\n").slice(0, 80_000);
    if (text.trim().length < 40 && input.message.trim().length > 80) {
      text = `${text}\n${input.message.trim()}`.slice(0, 80_000);
    }

    const reading = readTechnicalDrawing({
      fileName: drawings.map((attachment) => attachment.name ?? "").filter(Boolean).join(", "),
      mimeType: drawings[0]?.mimeType,
      text,
      warnings,
      jobLocation: input.jobLocation,
      locale,
    });
    const html = renderTechnicalDrawingHtml(reading);
    const save = reading.saveBudget;
    const saveAction = save && input.jobId && input.canSaveBudget
      ? this.saveAction(locale, input.jobId, save)
      : null;
    return { html, saveAction };
  }

  private saveAction(
    locale: DrawingLocale,
    jobId: string,
    budget: { materials: number; labor: number; total: number },
  ): PrometeoProposedAction {
    const en = locale === "en";
    return {
      id: "chat-save_drawing_budget",
      namespace: "chat",
      tool: "save_drawing_budget",
      label: en ? "Save budget to the job" : "Guardar presupuesto en el trabajo",
      description: en
        ? "Asks for confirmation, then the tool registry writes the base budget. It does not run by itself."
        : "Pide confirmación y después el registro de herramientas escribe el presupuesto base. No se guarda solo.",
      riskLevel: "medium",
      approvalPolicy: "confirm",
      requiresApproval: true,
      status: "proposed",
      reason: "technical_drawing_budget",
      input: {
        registryNamespace: "jobs",
        registryTool: "save_drawing_budget",
        jobId,
        materials: budget.materials,
        labor: budget.labor,
        total: budget.total,
        source: "technical-drawing-reader",
        confirmText: en
          ? "Save this base budget on the job? It is not stored until you confirm."
          : "¿Guardar este presupuesto base en el trabajo? No se guarda hasta que confirmes.",
      },
    };
  }

  private async readPdf(key: string, mimeType: string, fileName: string): Promise<{ text: string; warnings: string[]; warning?: string }> {
    if (!this.storage) {
      return { text: "", warnings: [], warning: "No se pudo abrir el PDF guardado." };
    }
    try {
      const buffer = await this.storage.readBuffer(key);
      if (buffer.length > MAX_PDF_BYTES) {
        return { text: "", warnings: [], warning: `${fileName} supera 25 MB.` };
      }
      const parsed = await this.parser.parseBuffer(buffer, mimeType, fileName);
      return { text: parsed.text, warnings: parsed.warnings };
    } catch (error) {
      const message = error instanceof Error ? error.message : "pdf";
      this.logger.warn(`No se pudo leer el PDF del chat: ${message}`);
      return { text: "", warnings: [], warning: "No se pudo extraer el texto del PDF." };
    }
  }
}
