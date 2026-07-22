export type SwarmEvent = {
  run_id: string;
  ts: string;
  agent: string;
  event_type:
    | "spawned"
    | "sql"
    | "evidence"
    | "critique"
    | "confidence"
    | "verdict"
    | "error"
    | string;
  payload: unknown;
  confidence: number;
};

export type EvidencePayload = {
  agent: string;
  title: string;
  chartType: "line" | "bar" | "heatmap" | "timeline" | "stat";
  sql: string;
  rows: Record<string, unknown>[];
};

export type UsagePayload = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
};

export type VerdictPayload = {
  verdict?: string;
  timeline?: string;
  action?: string;
  confidence?: number;
  critiques?: { agent: string; note: string }[];
};
