"use client";

import { useEffect, useRef } from "react";
import type { SwarmEvent } from "@/lib/types";
import { agentColor, agentBg } from "@/lib/ui";

const TAG_COLORS: Record<string, { fg: string; bg: string }> = {
  spawned: { fg: "#28f5a4", bg: "rgba(40,245,164,0.10)" },
  sql: { fg: "#5aabff", bg: "rgba(90,171,255,0.10)" },
  evidence: { fg: "#a78bfa", bg: "rgba(167,139,250,0.10)" },
  confidence: { fg: "#f5c518", bg: "rgba(245,197,24,0.10)" },
  critique: { fg: "#fb923c", bg: "rgba(251,146,60,0.10)" },
  verdict: { fg: "#fcff74", bg: "rgba(252,255,116,0.10)" },
  usage: { fg: "#fb923c", bg: "rgba(251,146,60,0.10)" },
  error: { fg: "#f87171", bg: "rgba(248,113,113,0.10)" },
};

function describe(e: SwarmEvent): string {
  const p = (e.payload ?? {}) as Record<string, unknown>;
  switch (e.event_type) {
    case "spawned":
      return "agent spawned";
    case "sql": {
      const sql = typeof p.sql === "string" ? p.sql.replace(/\s+/g, " ").slice(0, 80) : "query";
      return `${sql} → ${p.rowCount ?? "?"} rows`;
    }
    case "evidence":
      return `evidence: ${typeof p.title === "string" ? p.title : "chart"}`;
    case "confidence":
      return `staked ${Math.round(e.confidence * 100)}% confidence`;
    case "critique":
      return typeof p.note === "string" ? p.note.slice(0, 80) : "critiqued a finding";
    case "verdict":
      return "VERDICT delivered";
    case "usage": {
      const inTok = Number(p.inputTokens ?? 0);
      const outTok = Number(p.outputTokens ?? 0);
      const cost = Number(p.costUsd ?? 0);
      const fmt = Intl.NumberFormat("en", { notation: "compact" });
      return `${fmt.format(inTok)} in + ${fmt.format(outTok)} out tokens → $${cost >= 0.1 ? cost.toFixed(2) : cost.toFixed(4)}`;
    }
    case "error":
      return typeof p.message === "string" ? p.message.slice(0, 80) : "error";
    default:
      return e.event_type;
  }
}

/** Terminal-style live agent log — every row is a row in market.agent_events. */
export default function ActivityFeed({
  events,
  busy,
}: {
  events: SwarmEvent[];
  busy: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to newest entry while investigating.
  useEffect(() => {
    if (busy && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [events.length, busy]);

  return (
    <div className="panel fade-up flex flex-col">
      <div className="panel-header">
        <span className="micro-label">Swarm activity</span>
        <span className="chip font-mono">{events.length}</span>
        {busy && (
          <span className="ml-auto flex items-center gap-1.5 text-[11px]" style={{ color: "var(--tr-green)" }}>
            <span className="pulse-dot" style={{ background: "var(--tr-green)" }} />
            live
          </span>
        )}
      </div>

      <div
        ref={scrollRef}
        className="max-h-[560px] flex-1 overflow-y-auto p-2 font-mono text-[11px] leading-relaxed"
        style={{ background: "var(--bg)", borderRadius: "0 0 12px 12px" }}
      >
        {events.length === 0 ? (
          <div className="flex h-32 items-center justify-center font-sans text-sm text-faint">
            No activity yet
          </div>
        ) : (
          events.map((e, i) => {
            const tag = TAG_COLORS[e.event_type] ?? { fg: "#9aa1af", bg: "rgba(154,161,175,0.08)" };
            const time = e.ts.includes(" ") ? e.ts.split(" ")[1].split(".")[0] : e.ts;
            return (
              <div key={`${e.ts}-${i}`} className="flex items-baseline gap-2 rounded px-2 py-[3px] hover:bg-white/[0.03]">
                <span className="shrink-0 tabular-nums text-faint">{time}</span>
                <span
                  className="shrink-0 rounded px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider"
                  style={{ color: tag.fg, background: tag.bg }}
                >
                  {e.event_type}
                </span>
                <span
                  className="shrink-0 rounded px-1.5 py-px text-[9px] font-semibold"
                  style={{ color: agentColor(e.agent), background: agentBg(e.agent) }}
                >
                  {e.agent}
                </span>
                <span className="min-w-0 truncate text-dim" title={describe(e)}>
                  {describe(e)}
                </span>
              </div>
            );
          })
        )}
        {busy && (
          <div className="flex items-center gap-2 px-2 py-1 text-faint">
            <span className="animate-pulse">▋</span>
          </div>
        )}
      </div>
    </div>
  );
}
