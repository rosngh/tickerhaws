import { NextResponse } from "next/server";
import { tasks } from "@trigger.dev/sdk";
import type { investigate } from "@/trigger/orchestrator";
import { registerInvestigation } from "@/lib/pg";

export async function POST(req: Request) {
  const { question } = await req.json();
  if (!question || typeof question !== "string") {
    return NextResponse.json({ error: "question required" }, { status: 400 });
  }
  const handle = await tasks.trigger<typeof investigate>("market-investigate", {
    question,
  });
  // OLTP registry row — UPDATEd by the orchestrator when the verdict lands.
  await registerInvestigation({ runId: handle.id, question, source: "manual" });
  return NextResponse.json({ runId: handle.id });
}
