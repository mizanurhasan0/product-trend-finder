import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { configureApp } from "./bootstrap.js";
import type { Env } from "./config/env.js";

const app = await NestFactory.create(AppModule);
configureApp(app);
const config = app.get<ConfigService<Env, true>>(ConfigService);
const port = config.get("API_PORT", { infer: true });
await app.listen(port, config.get("API_HOST", { infer: true }));
new Logger("Bootstrap").log(`API listening on :${port} (docs: /api/docs)`);
