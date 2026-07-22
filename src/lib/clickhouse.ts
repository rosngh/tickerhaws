import { createClient, type ClickHouseClient } from "@clickhouse/client";

let client: ClickHouseClient | null = null;

/** Lazily-created ClickHouse client (avoids requiring env vars at build time). */
export function clickhouse(): ClickHouseClient {
  if (!client) {
    client = createClient({
      url: process.env.CLICKHOUSE_URL,
      username: process.env.CLICKHOUSE_USER ?? "default",
      password: process.env.CLICKHOUSE_PASSWORD,
      database: process.env.CLICKHOUSE_DATABASE ?? "market",
      clickhouse_settings: {
        async_insert: 1,
        wait_for_async_insert: 1,
      },
    });
  }
  return client;
}

/** Run a read-only query and return rows as JSON objects. */
export async function query<T = Record<string, unknown>>(
  sql: string,
): Promise<T[]> {
  const rs = await clickhouse().query({ query: sql, format: "JSONEachRow" });
  return rs.json<T>();
}

/** Insert rows into a table. */
export async function insert(
  table: string,
  rows: Record<string, unknown>[],
): Promise<void> {
  if (rows.length === 0) return;
  await clickhouse().insert({ table, values: rows, format: "JSONEachRow" });
}

/** Record an event in the swarm's own telemetry table (glass-box layer). */
export async function logAgentEvent(event: {
  run_id: string;
  agent: string;
  event_type:
    | "spawned"
    | "sql"
    | "evidence"
    | "critique"
    | "confidence"
    | "verdict"
    | "usage"
    | "error";
  payload: unknown;
  confidence?: number;
}): Promise<void> {
  await insert("agent_events", [
    {
      run_id: event.run_id,
      ts: new Date().toISOString().replace("T", " ").replace("Z", ""),
      agent: event.agent,
      event_type: event.event_type,
      payload: JSON.stringify(event.payload),
      confidence: event.confidence ?? 0,
    },
  ]);
}
