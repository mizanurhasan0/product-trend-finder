import {
  Injectable,
  StreamableFile,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import type { ApiSuccess } from "@gpi/shared-types";
import { map, type Observable } from "rxjs";

/** Wraps every successful response in the standard `{ success, data }` envelope (file downloads pass through). */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(
    _ctx: ExecutionContext,
    next: CallHandler,
  ): Observable<ApiSuccess<unknown> | StreamableFile> {
    return next
      .handle()
      .pipe(
        map((data) => (data instanceof StreamableFile ? data : { success: true as const, data })),
      );
  }
}
