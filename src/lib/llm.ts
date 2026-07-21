import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";

/**
 * Pick a model. Preference order:
 *  1. Amazon Bedrock (Claude) — uses the standard AWS credential chain
 *     (env keys, AWS_PROFILE, SSO). Enabled when AWS_REGION is set.
 *  2. Anthropic direct — set ANTHROPIC_API_KEY
 *  3. OpenAI — set OPENAI_API_KEY
 *
 * LLM_MODEL / LLM_MODEL_FAST override the defaults.
 */
export function pickModel(tier: "smart" | "fast" = "smart") {
  if (process.env.AWS_REGION || process.env.AWS_BEARER_TOKEN_BEDROCK) {
    const bedrock = createAmazonBedrock({
      region: process.env.AWS_REGION ?? "us-east-1",
      credentialProvider: fromNodeProviderChain(),
    });
    return bedrock(
      tier === "fast"
        ? (process.env.LLM_MODEL_FAST ??
            "us.anthropic.claude-haiku-4-5-20251001-v1:0")
        : (process.env.LLM_MODEL ??
            "us.anthropic.claude-sonnet-4-5-20250929-v1:0"),
    );
  }
  if (process.env.ANTHROPIC_API_KEY) {
    return anthropic(process.env.LLM_MODEL ?? "claude-sonnet-4-5");
  }
  return openai(process.env.LLM_MODEL ?? "gpt-4o-mini");
}
