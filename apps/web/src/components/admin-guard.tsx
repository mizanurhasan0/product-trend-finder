"use client";

import { ApiError } from "@gpi/api-client";
import { ErrorState, Forbidden } from "./ui";

/** 403 shows a clear "no permission" state; other errors a retryable error. */
export function QueryError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (error instanceof ApiError && error.status === 403) return <Forbidden />;
  return <ErrorState error={error} onRetry={onRetry} />;
}
