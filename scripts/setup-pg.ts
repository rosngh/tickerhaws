/**
 * One-shot OLTP setup: initialises the Postgres schema, then creates the
 * ClickHouse→Postgres bridge table and round-trips a query through it.
 *   npx tsx --env-file=.env.local scripts/setup-pg.ts
 */
import { getSentinelConfig, pgEnabled } from "../src/lib/pg";
import { ensurePgBridge } from "../src/lib/pg-bridge";
import { query } from "../src/lib/clickhouse";

async function main() {
  if (!pgEnabled()) {
    console.error("PG_URL is not set in .env.local — add your Postgres connection string first.");
    process.exit(1);
  }
  // Touching the config initialises the schema and seeds the singleton row.
  const config = await getSentinelConfig();
  console.log("Postgres schema ready. sentinel_config:", config);

  await ensurePgBridge(console.log);

  // Prove the bridge: this SELECT runs in ClickHouse but reads Postgres.
  const rows = await query(
    `SELECT count() AS registered, countIf(status = 'done') AS completed
     FROM investigations_pg`,
  );
  console.log("ClickHouse reading Postgres through the bridge:", rows);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("setup-pg failed:", err);
    process.exit(1);
  });
