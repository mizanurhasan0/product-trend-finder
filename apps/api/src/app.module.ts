import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AllExceptionsFilter } from "./common/http-exception.filter.js";
import { ResponseEnvelopeInterceptor } from "./common/response.interceptor.js";
import { validateEnv, type Env } from "./config/env.js";
import { ProductsModule } from "./products/products.module.js";
import { AnalyticsModule } from "./analytics/analytics.module.js";
import { AiModule } from "./ai/ai.module.js";
import { MarketModule } from "./market/market.module.js";
import { MeModule } from "./me/me.module.js";
import { AdminModule } from "./admin/admin.module.js";
import { AuditModule } from "./audit/audit.service.js";
import { AuthModule } from "./auth/auth.module.js";
import { JwtAuthGuard, RbacGuard } from "./auth/auth.guard.js";
import { CategoriesModule } from "./categories/categories.module.js";
import { CountriesModule } from "./countries/countries.module.js";
import { DatabaseModule } from "./database/database.module.js";
import { HealthModule } from "./health/health.module.js";
import { QueuesModule } from "./queues/queues.module.js";
import { RedisModule } from "./redis/redis.module.js";
import { ConfigService } from "@nestjs/config";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../../.env", ".env"], // monorepo root first, then app-local override
      validate: validateEnv,
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => [
        {
          ttl: config.get("RATE_LIMIT_TTL_SECONDS", { infer: true }) * 1000,
          limit: config.get("RATE_LIMIT_MAX", { infer: true }),
        },
      ],
    }),
    DatabaseModule,
    RedisModule,
    QueuesModule,
    AuditModule,
    AuthModule,
    CountriesModule,
    CategoriesModule,
    HealthModule,
    AdminModule,
    ProductsModule,
    AnalyticsModule,
    AiModule,
    MarketModule,
    MeModule,
  ],
  providers: [
    // Order matters: throttle first, then authenticate, then authorize.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RbacGuard },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
