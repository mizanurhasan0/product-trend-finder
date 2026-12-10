import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import pg from "pg";

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
export const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://localhost:6379/15";
/** Integration tests need real PostgreSQL + Redis; they are skipped (visibly) when TEST_DATABASE_URL is unset. */
export const integrationEnabled = Boolean(TEST_DATABASE_URL);

export interface MailCapture {
  resetUrls: string[];
}

export async function createTestApp(opts: { llm?: unknown } = {}): Promise<{
  app: INestApplication;
  mail: MailCapture;
  pool: pg.Pool;
}> {
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: TEST_DATABASE_URL,
    REDIS_URL: TEST_REDIS_URL,
    JWT_ACCESS_SECRET: "test-secret-test-secret-test-secret-0123456789",
    RATE_LIMIT_MAX: "100000",
    AUTH_RATE_LIMIT_MAX: "100000",
    SWAGGER_ENABLED: "false",
    CREDENTIAL_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  });

  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 2 });
  await migrate(drizzle(pool), {
    migrationsFolder: fileURLToPath(new URL("../../../../packages/db/drizzle", import.meta.url)),
  });

  // Imported after the environment is prepared so ConfigModule validates the test values.
  const { AppModule } = await import("../app.module.js");
  const { MailService } = await import("../auth/mail.service.js");
  const { configureApp } = await import("../bootstrap.js");
  const { EMBEDDINGS, LLM } = await import("../ai/ai.providers.js");

  const mail: MailCapture = { resetUrls: [] };
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue({
      sendPasswordReset: async (_email: string, url: string) => void mail.resetUrls.push(url),
    });
  // AI is off unless a test supplies a provider (tests never call a real, billed AI API).
  builder = builder
    .overrideProvider(LLM)
    .useValue(opts.llm ?? null)
    .overrideProvider(EMBEDDINGS)
    .useValue(null);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return { app, mail, pool };
}
