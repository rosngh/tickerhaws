/**
 * Smoke test: one mini specialist agent end-to-end (Bedrock + tool-calling +
 * ClickHouse), outside Trigger.dev.
 *   npx tsx --env-file=.env.local scripts/smoke-agent.ts
 */
import { generateText, tool, stepCountIs } from "ai";
import { z } from "zod";
import { pickModel } from "../src/lib/llm";
import { query } from "../src/lib/clickhouse";
import { SCHEMA_FOR_AGENTS } from "../src/lib/schema";

async function main() {
  const { text, steps } = await generateText({
    model: pickModel("fast"),
    system: `You are a logs investigator. ${SCHEMA_FOR_AGENTS}
Run 1-2 SQL queries, then answer in one sentence.`,
    prompt: "Was there an error spike in the last 7 days? Which service and when?",
    tools: {
      run_sql: tool({
        description: "Run a read-only ClickHouse SELECT query.",
        inputSchema: z.object({ sql: z.string() }),
        execute: async ({ sql }) => {
          console.log("\n[SQL]", sql.replace(/\s+/g, " ").slice(0, 200));
          try {
            const rows = await query(sql);
            console.log("[ROWS]", rows.length);
            return { rows: rows.slice(0, 100) };
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.log("[ERR]", message.slice(0, 200));
            return { error: message };
          }
        },
      }),
    },
    stopWhen: stepCountIs(6),
  });

  console.log("\n[STEPS]", steps.length);
  console.log("[ANSWER]", text);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("SMOKE FAILED:", err);
    process.exit(1);
  },
);
