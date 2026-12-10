import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { redisConnectionFromUrl } from "@gpi/config";
import { ALL_QUEUE_NAMES, DEFAULT_JOB_OPTIONS, type QueueName } from "@gpi/shared-types";
import { Queue } from "bullmq";
import type { Env } from "../config/env.js";

export const QUEUES = Symbol("QUEUES");
export type QueueRegistry = Map<QueueName, Queue>;

@Injectable()
class QueuesLifecycle implements OnApplicationShutdown {
  constructor(@Inject(QUEUES) private readonly queues: QueueRegistry) {}
  async onApplicationShutdown(): Promise<void> {
    await Promise.all([...this.queues.values()].map((q) => q.close()));
  }
}

/**
 * Producer side of every BullMQ queue. Job processors live in apps/data-worker; the API only
 * enqueues (research tasks, collection triggers) and reads queue state for the admin panel.
 */
@Global()
@Module({
  providers: [
    {
      provide: QUEUES,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): QueueRegistry => {
        const connection = redisConnectionFromUrl(config.get("REDIS_URL", { infer: true }));
        return new Map(
          ALL_QUEUE_NAMES.map((name) => [
            name,
            new Queue(name, {
              connection,
              defaultJobOptions: {
                ...DEFAULT_JOB_OPTIONS,
                backoff: { ...DEFAULT_JOB_OPTIONS.backoff },
              },
            }),
          ]),
        );
      },
    },
    QueuesLifecycle,
  ],
  exports: [QUEUES],
})
export class QueuesModule {}
