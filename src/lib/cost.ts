/**
 * Model cost estimation — turns token usage into USD so every investigation
 * reports what it cost. Prices are per MILLION tokens (on-demand, us-east-1
 * Bedrock / provider list prices). Matching is by substring so Bedrock
 * inference-profile ids ("us.anthropic.claude-sonnet-4-5-...") resolve too.
 */
const PRICES: { match: string; input: number; output: number }[] = [
  { match: "claude-opus", input: 15, output: 75 },
  { match: "claude-sonnet", input: 3, output: 15 },
  { match: "claude-haiku", input: 1, output: 5 },
  { match: "gpt-4o-mini", input: 0.15, output: 0.6 },
  { match: "gpt-4o", input: 2.5, output: 10 },
];

const DEFAULT_PRICE = { input: 3, output: 15 }; // assume Sonnet-class if unknown

export function estimateCostUsd(
  modelId: string,
  inputTokens: number,
  outputTokens: number,
): number {
  const id = modelId.toLowerCase();
  const p = PRICES.find((x) => id.includes(x.match)) ?? DEFAULT_PRICE;
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

export type UsagePayload = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
};
