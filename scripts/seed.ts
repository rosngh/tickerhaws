/**
 * Standalone ingester: npx tsx --env-file=.env.local scripts/seed.ts
 * (Same logic the `market-ingest` Trigger.dev task runs.)
 */
import { runIngest } from "../src/lib/ingest-core";
runIngest(console.log)
  .then((r) => {
    console.log("Ingest complete:", r);
    process.exit(0);
  })
  .catch((err) => {
    console.error("Ingest failed:", err);
    process.exit(1);
  });
