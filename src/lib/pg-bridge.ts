import { createClient } from "@clickhouse/client";
import { pgEnabled } from "@/lib/pg";

/**
 * The OLAP↔OLTP bridge: a ClickHouse table backed by the PostgreSQL engine,
 * giving ClickHouse (and therefore the agents) a LIVE view into the
 * transactional investigations registry. No sync jobs, no CDC pipeline —
 * every SELECT against market.investigations_pg is proxied to Postgres at
 * query time, so agents can JOIN past verdicts against market data in one
 * SQL statement.
 */
export async function ensurePgBridge(log: (msg: string) => void): Promise<boolean> {
  if (!pgEnabled()) {
    log("PG bridge skipped — PG_URL not set");
    return false;
  }
  const u = new URL(process.env.PG_URL!);
  const host = `${u.hostname}:${u.port || 5432}`;
  const db = u.pathname.replace(/^\//, "") || "postgres";
  const user = decodeURIComponent(u.username);
  const password = decodeURIComponent(u.password);

  const ch = createClient({
    url: process.env.CLICKHOUSE_URL,
    username: process.env.CLICKHOUSE_USER ?? "default",
    password: process.env.CLICKHOUSE_PASSWORD,
  });
  try {
    // Recreate so credential/host changes take effect.
    await ch.command({ query: `DROP TABLE IF EXISTS market.investigations_pg` });
    await ch.command({
      query: `
        CREATE TABLE market.investigations_pg (
          run_id     String,
          question   String,
          source     String,
          status     String,
          verdict    Nullable(String),
          confidence Nullable(Float32),
          cost_usd   Nullable(Float32),
          started_at DateTime64(3)
        ) ENGINE = PostgreSQL('${host}', '${db}', 'investigations', '${user}', '${password}')`,
    });
    log(`PG bridge ready: market.investigations_pg → ${host}/${db}.investigations`);
    return true;
  } finally {
    await ch.close();
  }
}
