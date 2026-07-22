import { NextResponse } from "next/server";
import { tasks, runs } from "@trigger.dev/sdk";
import type { liveScan } from "@/trigger/live";

/**
 * POST /api/live — poll fresh Binance klines, run the sentinel scan, and
 * (if a z-score breach is found) auto-trigger the investigation swarm.
 * Waits for the scan task to finish so the UI can show the outcome.
 * Body (optional): { volZ?: number, retZ?: number } threshold overrides.
 */
export async function POST(req: Request) {
  let body: { volZ?: number; retZ?: number } = {};
  try {
    body = await req.json();
  } catch {
    // empty body is fine
  }
  const handle = await tasks.trigger<typeof liveScan>("market-live-scan", body);

  // Poll the run to completion (scan is quick: one fetch + two queries).
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const run = await runs.retrieve(handle.id);
    if (run.status === "COMPLETED") {
      return NextResponse.json({ scanRunId: handle.id, ...((run.output ?? {}) as object) });
    }
    if (["FAILED", "CANCELED", "CRASHED", "TIMED_OUT", "SYSTEM_FAILURE"].includes(run.status)) {
      return NextResponse.json(
        { scanRunId: handle.id, error: `scan ${run.status}` },
        { status: 500 },
      );
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return NextResponse.json({ scanRunId: handle.id, error: "scan timeout" }, { status: 504 });
}
