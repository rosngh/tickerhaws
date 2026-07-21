"use client";

import ReactECharts from "echarts-for-react";
import type { SwarmEvent } from "@/lib/types";
import { agentColor } from "@/lib/ui";

type Stake = { confidence: number; findings?: string };

/**
 * The "hypothesis market": live line chart of each agent's confidence over
 * time (from confidence/verdict events), plus latest stakes underneath.
 */
export default function ConfidenceMarket({ events }: { events: SwarmEvent[] }) {
  // Build per-agent time series from confidence events.
  const series = new Map<string, { ts: string; v: number }[]>();
  const latest = new Map<string, Stake>();
  for (const e of events) {
    if (e.event_type === "confidence" || e.event_type === "verdict") {
      const arr = series.get(e.agent) ?? [];
      arr.push({ ts: e.ts, v: e.confidence });
      series.set(e.agent, arr);
      latest.set(e.agent, {
        confidence: e.confidence,
        findings: (e.payload as { findings?: string })?.findings,
      });
    }
  }
  const entries = Array.from(latest.entries());
  const mean =
    entries.length > 0
      ? entries.reduce((s, [, v]) => s + v.confidence, 0) / entries.length
      : 0;
  const consensusPct = Math.round(mean * 100);

  // Shared x-axis: all confidence event timestamps in order.
  const allTs = Array.from(
    new Set(
      events
        .filter((e) => e.event_type === "confidence" || e.event_type === "verdict")
        .map((e) => e.ts)
    )
  );
  const short = (t: string) => (t.includes(" ") ? t.split(" ")[1].split(".")[0] : t);

  const option = {
    backgroundColor: "transparent",
    grid: { left: 36, right: 14, top: 14, bottom: 26 },
    tooltip: { trigger: "axis", backgroundColor: "#171a22", borderColor: "#23262f", textStyle: { color: "#e6e8ee", fontSize: 11 } },
    xAxis: {
      type: "category",
      data: allTs.map(short),
      axisLabel: { color: "#5c6370", fontSize: 9 },
      axisLine: { lineStyle: { color: "#23262f" } },
    },
    yAxis: {
      type: "value",
      min: 0,
      max: 100,
      axisLabel: { color: "#5c6370", fontSize: 9, formatter: "{value}%" },
      splitLine: { lineStyle: { color: "#1a1d25" } },
    },
    series: Array.from(series.entries()).map(([agent, pts]) => {
      const c = agentColor(agent);
      // map points onto shared axis
      const byTs = new Map(pts.map((p) => [p.ts, Math.round(p.v * 100)]));
      let last: number | null = null;
      const data = allTs.map((t) => {
        const v = byTs.get(t);
        if (v != null) last = v;
        return last;
      });
      return {
        name: agent,
        type: "line",
        smooth: true,
        showSymbol: true,
        symbolSize: 5,
        connectNulls: true,
        data,
        lineStyle: { width: 2, color: c },
        itemStyle: { color: c },
      };
    }),
  };

  return (
    <div className="panel fade-up flex h-full flex-col">
      <div className="panel-header">
        <span className="micro-label">Confidence market</span>
        {entries.length > 0 && (
          <span
            className="ml-auto chip font-mono tabular-nums"
            style={{
              color: mean >= 0.8 ? "var(--tr-green)" : mean >= 0.5 ? "var(--ch-gold)" : "var(--orange)",
              borderColor: mean >= 0.8 ? "rgba(40,245,164,0.4)" : "rgba(245,197,24,0.4)",
            }}
          >
            {consensusPct}% consensus
          </span>
        )}
      </div>

      <div className="flex-1 p-3">
        {entries.length === 0 ? (
          <div className="flex h-full min-h-[200px] items-center justify-center text-sm text-faint">
            Agents haven&apos;t staked confidence yet…
          </div>
        ) : (
          <>
            <ReactECharts option={option} style={{ height: 210 }} notMerge />
            <div className="mt-2 space-y-2.5 border-t pt-3" style={{ borderColor: "var(--border)" }}>
              {entries.map(([agent, stake]) => {
                const pct = Math.round(stake.confidence * 100);
                const c = agentColor(agent);
                return (
                  <div key={agent}>
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="h-2 w-2 rounded-full" style={{ background: c }} />
                      <span className="font-medium text-dim">{agent}</span>
                      <span className="ml-auto font-mono tabular-nums" style={{ color: c }}>{pct}%</span>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full" style={{ background: "var(--border)" }}>
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${pct}%`, background: c }}
                      />
                    </div>
                    {stake.findings && (
                      <div className="mt-0.5 line-clamp-1 text-[10px] text-faint" title={stake.findings}>
                        {stake.findings}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
