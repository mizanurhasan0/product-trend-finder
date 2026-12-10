import type { Logger } from "@gpi/connectors";

// Structured JSON lines on stderr (stdout is left free for tooling).
const emit = (level: string, msg: string, meta?: Record<string, unknown>) =>
  process.stderr.write(
    `${JSON.stringify({ level, time: new Date().toISOString(), msg, ...meta })}\n`,
  );

export const logger: Logger = {
  debug: () => undefined,
  info: (m, x) => emit("info", m, x),
  warn: (m, x) => emit("warn", m, x),
  error: (m, x) => emit("error", m, x),
};
