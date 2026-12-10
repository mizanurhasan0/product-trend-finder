import { ConflictException } from "@nestjs/common";

/** Maps PostgreSQL unique-violation (23505) to HTTP 409; rethrows anything else. */
export function rethrowConflict(err: unknown, message: string): never {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  if (code === "23505") throw new ConflictException(message);
  throw err;
}
