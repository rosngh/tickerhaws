import { NextResponse } from "next/server";
import { tasks } from "@trigger.dev/sdk";
import type { investigate } from "@/trigger/orchestrator";

export async function POST(req: Request) {
  const { question } = await req.json();
  if (!question || typeof question !== "string") {
    return NextResponse.json({ error: "question required" }, { status: 400 });
  }
  const handle = await tasks.trigger<typeof investigate>("market-investigate", {
    question,
  });
  return NextResponse.json({ runId: handle.id });
}
