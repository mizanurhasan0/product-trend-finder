import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";
import type { ApiFailure } from "@gpi/shared-types";
import type { Response } from "express";

/** Converts every error into the standard failure envelope; never leaks stack traces. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    let message = "Internal server error";
    let details: unknown;
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      message =
        typeof body === "string"
          ? body
          : ((body as { message?: string | string[] }).message?.toString() ?? exception.message);
      if (typeof body === "object") details = body;
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    }
    // The rate limiter's default text ("ThrottlerException: Too Many Requests") is not for end users.
    if (status === HttpStatus.TOO_MANY_REQUESTS)
      message = "Too many requests. Please wait a minute and try again.";

    const payload: ApiFailure = {
      success: false,
      error: {
        code: HttpStatus[status] ?? "ERROR",
        message,
        ...(details !== undefined ? { details } : {}),
      },
    };
    res.status(status).json(payload);
  }
}
