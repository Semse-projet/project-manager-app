import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from "@nestjs/common";
import { SemseLoggerService } from "../infrastructure/observability/semse-logger.service.js";
import { resolveRequestId } from "./request-id.js";
import { AccessDenyAuditor, buildDenyRecord } from "./access-deny-audit.js";

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(
    private readonly logger: SemseLoggerService,
    private readonly denyAuditor?: AccessDenyAuditor
  ) {}

  /** T-04: registra el 403 sin esperar ni alterar la respuesta (AC-06). */
  private auditDeny(exception: unknown, request: unknown, requestId: string): void {
    if (!this.denyAuditor) return;
    try {
      const record = buildDenyRecord(exception, (request ?? {}) as never, requestId);
      if (!record) return;
      this.denyAuditor.record(record).catch((error: unknown) => {
        this.logger.warn("access_deny_audit_failed", {
          requestId,
          error: error instanceof Error ? error.message : String(error)
        });
      });
    } catch {
      // Nunca cambia la respuesta.
    }
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const request = ctx.getRequest();

    const requestId = resolveRequestId(request?.headers ?? {});

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      this.logger.warn("http_exception", {
        status,
        requestId,
        path: request?.url,
        method: request?.method
      });
      if (status === HttpStatus.FORBIDDEN) {
        this.auditDeny(exception, request, requestId);
      }

      const retryAfterSeconds = (exception as { retryAfterSeconds?: unknown }).retryAfterSeconds;
      if (
        Number.isInteger(retryAfterSeconds) &&
        Number(retryAfterSeconds) > 0 &&
        typeof response?.header === "function"
      ) {
        response.header("Retry-After", String(retryAfterSeconds));
      }

      response.status(status).send({
        requestId,
        error: {
          status,
          message: payload
        }
      });
      return;
    }

    const error = exception instanceof Error
      ? {
          name: exception.name,
          message: exception.message,
          stack: exception.stack
        }
      : {
          value: String(exception)
        };

    this.logger.error("http_unhandled_exception", {
      requestId,
      path: request?.url,
      method: request?.method,
      error
    });
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).send({
      requestId,
      error: {
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Internal server error"
      }
    });
  }
}
