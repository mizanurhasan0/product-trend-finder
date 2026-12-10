import { Module } from "@nestjs/common";
import { AiController } from "./ai.controller.js";
import { aiProviders } from "./ai.providers.js";
import { AiService } from "./ai.service.js";
import { ResearchController } from "./research.controller.js";

@Module({
  controllers: [AiController, ResearchController],
  providers: [...aiProviders, AiService],
  exports: [AiService],
})
export class AiModule {}
