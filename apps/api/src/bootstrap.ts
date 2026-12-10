import { VersioningType, type INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import type { Env } from "./config/env.js";

/** Shared by main.ts and integration tests so both exercise the same HTTP configuration. */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.setGlobalPrefix("api");
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: "1" });
  if (config.get("TRUST_PROXY", { infer: true })) {
    // Behind nginx: use X-Forwarded-For for client IPs (rate limiting, audit logs).
    (app.getHttpAdapter().getInstance() as { set(k: string, v: unknown): void }).set(
      "trust proxy",
      1,
    );
  }
  // Dataset imports post file text as JSON (<= ~10 MB); everything else is tiny.
  (app as INestApplication & { useBodyParser?: (t: string, o: object) => void }).useBodyParser?.(
    "json",
    { limit: "12mb" },
  );
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: config.get("CORS_ORIGINS", { infer: true }), credentials: true });
  app.enableShutdownHooks();

  if (config.get("SWAGGER_ENABLED", { infer: true })) {
    const doc = new DocumentBuilder()
      .setTitle("Global Product Intelligence API")
      .setDescription("Market intelligence REST API. All endpoints live under /api/v1.")
      .setVersion("0.1.0")
      .addBearerAuth()
      .build();
    SwaggerModule.setup("api/docs", app, SwaggerModule.createDocument(app, doc));
  }
}
