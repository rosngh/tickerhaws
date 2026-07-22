import { NextResponse } from "next/server";
import { query } from "@/lib/clickhouse";
import { listInvestigations, pgEnabled } from "@/lib/pg";

export const dynamic = "force-dynamic";

/**
 * GET /api/runs — the latest investigations (manual or sentinel-triggered).
 * Reads the OLTP registry (Postgres) when configured — point reads of
 * transactional state — and falls back to aggregating the OLAP telemetry
 * (ClickHouse) when it isn't.
 */
export async function GET() {
  if (pgEnabled()) {
    try {
      const inv = await listInvestigations(8);
      return NextResponse.json({
        source: "postgres",
        runs: inv.map((r) => ({
          runId: r.runId,
          started: r.startedAt,
          events: null,
          done: r.status === "done",
          auto: r.source === "sentinel",
          question: r.question,
          verdict: r.verdict,
          confidence: r.confidence,
          costUsd: r.costUsd,
        })),
      });
    } catch {
      // fall through to ClickHouse
    }
  }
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

  return NextResponse.json({ source: "clickhouse", runs });
}
