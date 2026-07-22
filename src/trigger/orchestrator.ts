import { task, batch, logger } from "@trigger.dev/sdk";
import { generateText } from "ai";
import { z } from "zod";
import { logAgentEvent, query } from "@/lib/clickhouse";
import { pickModel } from "@/lib/llm";
import { estimateCostUsd } from "@/lib/cost";
import { completeInvestigation, registerInvestigation } from "@/lib/pg";
import {
  priceAgent,
  volumeAgent,
  xassetAgent,
  newsAgent,
  type SpecialistResult,
} from "./agents";

const investigateInput = z.object({
  question: z.string().min(3),
});

/**
 * The orchestrator: fans out specialist quant agents in parallel, runs a
 * critic pass over their combined findings, and produces a final verdict
 * attributing market anomalies to real-world events.
 * All events land in market.agent_events, which the UI polls to render the
 * live agent graph, evidence cards, and confidence market.
 */
export const investigate = task({
  id: "market-investigate",
  maxDuration: 600,
  run: async (payload: { question: string }, { ctx }) => {
    const { question } = investigateInput.parse(payload);
    const runId = ctx.run.id;

    await logAgentEvent({
      run_id: runId,
      agent: "orchestrator",
      event_type: "spawned",
      payload: {
        question,
        specialists: ["price", "volume", "xasset", "news"],
      },
    });

    // --- Fan out: all specialists investigate in parallel ---
    const results = await batch.triggerByTaskAndWait([
      { task: priceAgent, payload: { runId, question } },
      { task: volumeAgent, payload: { runId, question } },
      { task: xassetAgent, payload: { runId, question } },
      { task: newsAgent, payload: { runId, question } },
    ]);

    const specialists: SpecialistResult[] = [];
    for (const run of results.runs) {
      if (run.ok) specialists.push(run.output as SpecialistResult);
      else logger.error("specialist failed", { error: run.error });
    }

    // --- Critic round: challenge weak evidence, synthesize a verdict ---
    const dossier = specialists
      .map(
        (s) =>
          `### ${s.agent} (confidence ${s.confidence})\n${s.findings}\nEvidence: ${s.evidence
            .map((e) => e.title)
            .join("; ")}`,
      )
      .join("\n\n");

    const criticModel = pickModel();
    const { text: verdictJson, usage: criticUsage } = await generateText({
      model: criticModel,
      system: `You are the critic in a multi-agent market anomaly war room. You receive findings from specialist quant agents (price action, volume, cross-asset correlation, event attribution).
Synthesize a verdict: WHAT moved abnormally, by HOW MUCH, and WHICH real-world event caused it. Be specific with instruments, percentages and dates.
Respond with ONLY a JSON object: {"verdict": "<one sentence: the anomaly and its cause>", "timeline": "<key moves in sequence, e.g. '2022-02-24 invasion; wheat +6%; rouble -9%; VIX 31'>", "action": "<one sentence: what a risk desk should watch or do>", "confidence": <0-1>, "critiques": [{"agent": "<name>", "note": "<one short critique>"}]}`,
      prompt: `Question: ${question}\n\nSpecialist findings:\n${dossier}`,
    });

    // Glass-box economics: log the critic's token spend too.
    const criticIn = criticUsage?.inputTokens ?? 0;
    const criticOut = criticUsage?.outputTokens ?? 0;
    await logAgentEvent({
      run_id: runId,
      agent: "critic",
      event_type: "usage",
      payload: {
        model: criticModel.modelId,
        inputTokens: criticIn,
        outputTokens: criticOut,
        costUsd: estimateCostUsd(criticModel.modelId, criticIn, criticOut),
      },
    });

    let verdict: Record<string, unknown>;
    try {
      verdict = JSON.parse(verdictJson.replace(/```json?|```/g, "").trim());
    } catch {
      verdict = { verdict: verdictJson, confidence: 0.5 };
    }

    await logAgentEvent({
      run_id: runId,
      agent: "critic",
      event_type: "verdict",
      payload: verdict,
      confidence: Number(verdict.confidence ?? 0.5),
    });

    // Close out the OLTP registry row: total cost is an OLAP aggregate over
    // the glass-box telemetry, written back into the transactional record.
    try {
      const [{ cost }] = await query<{ cost: string }>(`
        SELECT sum(JSONExtractFloat(payload, 'costUsd')) AS cost
        FROM agent_events WHERE run_id = '${runId}' AND event_type = 'usage'`);
      await registerInvestigation({ runId, question, source: "manual" }); // no-op if already registered
      await completeInvestigation({
        runId,
        verdict: String(verdict.verdict ?? "").slice(0, 500),
        confidence: Number(verdict.confidence ?? 0.5),
        costUsd: Number(cost ?? 0),
      });
    } catch (err) {
      logger.warn("OLTP registry update failed (non-fatal)", {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    return { runId, question, specialists, verdict };
  },
});
