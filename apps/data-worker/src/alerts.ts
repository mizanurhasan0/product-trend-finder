import { runAlerts, type Database } from "@gpi/db";
import type { AlertsJobData } from "@gpi/shared-types";
import type { Job } from "bullmq";
import type { Logger } from "@gpi/connectors";

/** Evaluates alerts and writes in-app notifications for alerts whose condition became true. */
export async function processAlerts(
  deps: { db: Database; logger: Logger },
  job: Pick<Job<AlertsJobData>, "data">,
) {
  const summary = await runAlerts(deps.db, job.data.alertIds);
  deps.logger.info("alerts evaluated", { ...summary, scoped: !!job.data.alertIds?.length });
  return summary;
}
