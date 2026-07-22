import { task, schedules, logger } from "@trigger.dev/sdk";
import { pollAndScan, type ScanOptions } from "@/lib/live-core";

/**
 * The sentinel loop: cheap SQL watches the live tape; the expensive agent
 * swarm only wakes up when the math says something is wrong.
 * - market-live-poll: cron every 5 minutes (runs in deployed envs; in dev,
 *   test it from the dashboard or use the on-demand scan below)
 * - market-live-scan: on-demand version the UI button triggers
 */
export const livePoll = schedules.task({
  id: "market-live-poll",
  cron: "*/5 * * * *",
  maxDuration: 120,
  run: async () => {
    const result = await pollAndScan();
    logger.log("live poll", result as unknown as Record<string, unknown>);
    return result;
  },
});

export const liveScan = task({
  id: "market-live-scan",
  maxDuration: 120,
  run: async (payload: ScanOptions | undefined) => {
    const result = await pollAndScan(payload ?? {});
    logger.log("live scan", result as unknown as Record<string, unknown>);
    return result;
  },
});
