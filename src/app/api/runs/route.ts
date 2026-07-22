import { NextResponse } from "next/server";
import { query } from "@/lib/clickhouse";

export const dynamic = "force-dynamic";

/**
 * GET /api/runs — the latest investigations (manual or sentinel-triggered),
 * so the UI can list them and deep-link into any run's replay.
 */
export async function GET() {
  const rows = await query<{
    run_id: string;
    started: string;
    events: string;
    hasVerdict: string;
    auto: string;
    question: string;
  }>(`
    SELECT
      run_id,
      toString(min(ts)) AS started,
      count() AS events,
      countIf(event_type = 'verdict') AS hasVerdict,
      countIf(agent = 'sentinel') AS auto,
      anyIf(payload, agent = 'orchestrator' AND event_type = 'spawned') AS question
    FROM agent_events
    GROUP BY run_id
    ORDER BY started DESC
    LIMIT 8`);

  const runs = rows.map((r) => {
    let question = "";
    try {
      question = (JSON.parse(r.question) as { question?: string }).question ?? "";
    } catch {
      // sentinel-only rows may not have an orchestrator payload yet
    }
    return {
      runId: r.run_id,
      started: r.started,
      events: Number(r.events),
      done: Number(r.hasVerdict) > 0,
      auto: Number(r.auto) > 0,
      question,
    };
  });

  return NextResponse.json({ runs });
}
