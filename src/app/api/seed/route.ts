import { NextResponse } from "next/server";
import { tasks } from "@trigger.dev/sdk";
import type { ingestMarketData } from "@/trigger/seed";

export async function POST() {
  const handle = await tasks.trigger<typeof ingestMarketData>(
    "market-ingest",
    undefined,
  );
  return NextResponse.json({ runId: handle.id });
}
