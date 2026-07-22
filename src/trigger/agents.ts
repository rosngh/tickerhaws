import { task, logger } from "@trigger.dev/sdk";
import { generateText, tool, stepCountIs } from "ai";
import { z } from "zod";
import { query, logAgentEvent } from "@/lib/clickhouse";
import { SCHEMA_FOR_AGENTS, PG_BRIDGE_SCHEMA } from "@/lib/schema";
import { pgEnabled } from "@/lib/pg";
import { pickModel } from "@/lib/llm";
import { estimateCostUsd } from "@/lib/cost";

export type Evidence = {
  agent: string;
  title: string;
  chartType: "line" | "bar" | "heatmap" | "timeline" | "stat";
  sql: string;
  rows: Record<string, unknown>[];
};

export type SpecialistResult = {
  agent: string;
  findings: string;
  confidence: number; // 0..1
  evidence: Evidence[];
};

const specialistInput = z.object({
  runId: z.string(),
  question: z.string(),
});

function isSelect(sql: string): boolean {
  const s = sql.trim().toLowerCase();
  return s.startsWith("select") || s.startsWith("with");
}

/**
 * Factory for a specialist investigator agent. Each specialist:
 *  - gets a narrow focus (logs / metrics / deploys)
 *  - can run read-only ClickHouse SQL
 *  - must submit evidence as chart specs, and finish with findings + confidence
 * Every action is logged to market.agent_events (the glass-box layer).
 */
function makeSpecialist(opts: {
  id: string;
  agentName: string;
  focus: string;
}) {
  return task({
    id: opts.id,
    maxDuration: 240,
    run: async (payload: {
      runId: string;
      question: string;
    }): Promise<SpecialistResult> => {
      const { runId, question } = specialistInput.parse(payload);
      const evidence: Evidence[] = [];
      let findings = "";
      let confidence = 0.5;

      await logAgentEvent({
        run_id: runId,
        agent: opts.agentName,
        event_type: "spawned",
        payload: { question },
      });

      const runSql = tool({
        description:
          "Run a read-only ClickHouse SELECT query against the market database. Returns JSON rows.",
        inputSchema: z.object({
          sql: z.string().describe("A single SELECT query. LIMIT 200 max."),
        }),
        execute: async ({ sql }) => {
          if (!isSelect(sql)) return { error: "Only SELECT queries allowed" };
          try {
            const rows = await query(sql);
            await logAgentEvent({
              run_id: runId,
              agent: opts.agentName,
              event_type: "sql",
              payload: { sql, rowCount: rows.length },
            });
            return { rows: rows.slice(0, 200) };
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            await logAgentEvent({
              run_id: runId,
              agent: opts.agentName,
              event_type: "error",
              payload: { sql, message },
            });
            return { error: message };
          }
        },
      });

      const submitEvidence = tool({
        description:
          "Submit a piece of visual evidence. Provide a title, chart type, and the SQL that produces the chart data. The SQL is re-executed and its rows rendered as a chart in the war room.",
        inputSchema: z.object({
          title: z.string(),
          chartType: z.enum(["line", "bar", "heatmap", "timeline", "stat"]),
          sql: z.string(),
        }),
        execute: async ({ title, chartType, sql }) => {
          if (!isSelect(sql)) return { error: "Only SELECT queries allowed" };
          try {
            const rows = await query(sql);
            const ev: Evidence = {
              agent: opts.agentName,
              title,
              chartType,
              sql,
              rows: rows.slice(0, 500),
            };
            evidence.push(ev);
            await logAgentEvent({
              run_id: runId,
              agent: opts.agentName,
              event_type: "evidence",
              payload: ev,
            });
            return { ok: true, rowCount: rows.length };
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            return { error: message };
          }
        },
      });

      const submitFindings = tool({
        description:
          "Finish your investigation. State your findings in <=3 short sentences and your confidence (0-1) that you identified a root-cause contribution.",
        inputSchema: z.object({
          findings: z.string(),
          confidence: z.number().min(0).max(1),
        }),
        execute: async (input) => {
          findings = input.findings;
          confidence = input.confidence;
          await logAgentEvent({
            run_id: runId,
            agent: opts.agentName,
            event_type: "confidence",
            payload: { findings: input.findings },
            confidence: input.confidence,
          });
          return { ok: true };
        },
      });

      const model = pickModel();
      const result = await generateText({
        model,
        system: `You are "${opts.agentName}", a specialist quant investigator in a multi-agent market anomaly war room.
Your focus: ${opts.focus}
${SCHEMA_FOR_AGENTS}${pgEnabled() ? PG_BRIDGE_SCHEMA : ""}
Process: explore with run_sql (2-4 queries), then submit 1-2 pieces of visual evidence with submit_evidence, then ALWAYS call submit_findings exactly once. Charts must aggregate over time buckets. Be quantitative and terse — cite exact percentages, dates, and z-scores.`,
        prompt: `Investigation question: ${question}`,
        tools: { run_sql: runSql, submit_evidence: submitEvidence, submit_findings: submitFindings },
        stopWhen: stepCountIs(10),
      });

      // Glass-box economics: log what this agent's reasoning cost.
      const usage = result.totalUsage ?? result.usage;
      const inputTokens = usage?.inputTokens ?? 0;
      const outputTokens = usage?.outputTokens ?? 0;
      await logAgentEvent({
        run_id: runId,
        agent: opts.agentName,
        event_type: "usage",
        payload: {
          model: model.modelId,
          inputTokens,
          outputTokens,
          costUsd: estimateCostUsd(model.modelId, inputTokens, outputTokens),
        },
      });

      logger.log(`${opts.agentName} done`, { confidence, evidence: evidence.length });
      return { agent: opts.agentName, findings, confidence, evidence };
    },
  });
}

export const priceAgent = makeSpecialist({
  id: "market-price-agent",
  agentName: "price",
  focus:
    "Price action (market.bars). Find abnormal daily returns, gaps, drawdowns and volatility regime shifts. Compute returns with lagInFrame (always nullIf the divisor) and z-scores vs a trailing 30-day window. Identify WHICH instruments moved, by how much, and exactly WHEN.",
});

export const volumeAgent = makeSpecialist({
  id: "market-volume-agent",
  agentName: "volume",
  focus:
    "Trading volume (market.bars where volume > 0, and minute-level market.klines for BTCUSDT/ETHUSDT). Find volume spikes vs trailing 30-day averages — a volume z-score > 3 is anomalous. For crypto event windows, use market.klines to pinpoint the exact HOUR volume exploded (aggregate with toStartOfHour).",
});

export const xassetAgent = makeSpecialist({
  id: "market-xasset-agent",
  agentName: "xasset",
  focus:
    "Cross-asset correlation (market.bars). Find dates when unusual COMBINATIONS of instruments moved together — e.g. wheat + oil + defense stocks + rouble all >2 sigma on the same day suggests geopolitics; equities + yields + crypto together suggests macro/elections. Group daily z-scores by date across asset classes and rank the most anomalous days.",
});

export const newsAgent = makeSpecialist({
  id: "market-news-agent",
  agentName: "news",
  focus:
    "Event attribution (market.news_events joined against market.bars). Given anomalous dates, find which curated world events coincide (join on toDate(ts) or +/- 2 days). Name the exact event, headline and timestamp that best explains the market move. Use chartType 'timeline' for event sequences.",
});
