import { task, logger } from "@trigger.dev/sdk";
import { runIngest } from "@/lib/ingest-core";

/**
 * Ingestion as a Trigger.dev background job: pulls real market data
 * (Yahoo Finance daily bars + Binance minute klines) into ClickHouse.
 * (Same logic runnable standalone via scripts/seed.ts.)
 */
export const ingestMarketData = task({
  id: "market-ingest",
  maxDuration: 900,
  run: async () => {
    return runIngest((msg) => logger.log(msg));
  },
});
