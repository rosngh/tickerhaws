import { NextResponse } from "next/server";
import { query } from "@/lib/clickhouse";

export const dynamic = "force-dynamic";

type AgentEventRow = {
  run_id: string;
  ts: string;
  agent: string;
  event_type: string;
  payload: string;
  confidence: number;
};

/** Poll endpoint: the UI reads the swarm's own telemetry from ClickHouse. */
export async function GET(
  _req: Request,
  { params }: { params: { runId: string } },
) {
  const runId = params.runId.replace(/[^a-zA-Z0-9_-]/g, "");
  const rows = await query<AgentEventRow>(
    `SELECT run_id, toString(ts) AS ts, agent, event_type, payload, confidence
     FROM agent_events
     WHERE run_id = '${runId}'
     ORDER BY ts ASC
     LIMIT 1000`,
  );
  const events = rows.map((r) => ({
    ...r,
    payload: safeParse(r.payload),
  }));
  return NextResponse.json({ events });
}

function safeParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}
