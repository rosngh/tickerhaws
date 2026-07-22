/** Shared UI constants — agent identity colors (Venue design system). */
export const AGENT_COLORS: Record<string, string> = {
  orchestrator: "#28f5a4",
  price: "#5b8def",
  volume: "#a78bfa",
  xasset: "#fb923c",
  news: "#2dd4bf",
  critic: "#f5c518",
  sentinel: "#fcff74",
};

export const AGENT_BG: Record<string, string> = {
  orchestrator: "rgba(40,245,164,0.10)",
  price: "rgba(91,141,239,0.12)",
  volume: "rgba(167,139,250,0.12)",
  xasset: "rgba(251,146,60,0.12)",
  news: "rgba(45,212,191,0.12)",
  critic: "rgba(245,197,24,0.12)",
};

export function agentColor(agent: string) {
  return AGENT_COLORS[agent] ?? "#9aa1af";
}

export function agentBg(agent: string) {
  return AGENT_BG[agent] ?? "rgba(154,161,175,0.10)";
}
