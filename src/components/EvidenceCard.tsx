"use client";

import { useState } from "react";
import ReactECharts from "echarts-for-react";
import type { EvidencePayload } from "@/lib/types";
import { agentColor, agentBg } from "@/lib/ui";

// Re-export for any legacy imports.
export { AGENT_COLORS } from "@/lib/ui";

const SERIES_PALETTE = ["#5b8def", "#f5c518", "#a78bfa", "#28f5a4", "#f87171", "#2dd4bf"];

function isNumericCol(rows: Record<string, unknown>[], c: string) {
  const v = rows.find((r) => r[c] != null)?.[c];
  return v != null && v !== "" && !isNaN(Number(v));
}

function looksLikeTime(v: unknown) {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v);
}

function shortTs(v: unknown) {
  const s = String(v);
  return looksLikeTime(s) ? s.slice(5, 16) : s.length > 22 ? s.slice(0, 22) + "…" : s;
}

/**
 * Renders agent-authored SQL results. Handles:
 *  - stat: single value → big number
 *  - timeline / no numeric columns → styled event list
 *  - heatmap: two category columns + one numeric → grid
 *  - line/bar: first time-ish/string column = x, numeric columns = series
 */
export default function EvidenceCard({ evidence }: { evidence: EvidencePayload }) {
  const [sqlOpen, setSqlOpen] = useState(false);
  const rows = evidence.rows ?? [];
  const cols = rows.length > 0 ? Object.keys(rows[0]) : [];
  const numCols = cols.filter((c) => isNumericCol(rows, c));
  const strCols = cols.filter((c) => !numCols.includes(c));
  const xCol = strCols.find((c) => looksLikeTime(rows[0]?.[c])) ?? strCols[0] ?? cols[0];
  const color = agentColor(evidence.agent);

  const isStat = evidence.chartType === "stat" || (rows.length === 1 && numCols.length === 1);
  const isEventList =
    !isStat && (numCols.length === 0 || (evidence.chartType === "timeline" && strCols.length >= 2));
  const isHeatmap =
    !isStat && !isEventList && evidence.chartType === "heatmap" && strCols.length >= 2 && numCols.length >= 1;

  return (
    <div
      className="fade-up rounded-lg border"
      style={{ background: "#0e1016", borderColor: "var(--border)" }}
    >
      <div className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: "var(--border)" }}>
        <span
          className="shrink-0 rounded px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider"
          style={{ color, background: agentBg(evidence.agent) }}
        >
          {evidence.agent}
        </span>
        <span className="truncate text-xs font-medium text-ink" title={evidence.title}>
          {evidence.title}
        </span>
      </div>

      <div className="px-3 py-2">
        {rows.length === 0 ? (
          <div className="flex h-40 items-center justify-center text-xs text-faint">no rows</div>
        ) : isStat ? (
          <StatView rows={rows} numCol={numCols[0]} labelCol={strCols[0]} color={color} />
        ) : isEventList ? (
          <EventList rows={rows} xCol={xCol} color={color} />
        ) : isHeatmap ? (
          <HeatmapView rows={rows} xCol={xCol} yCol={strCols.find((c) => c !== xCol)!} vCol={numCols[0]} />
        ) : (
          <SeriesChart rows={rows} xCol={xCol} numCols={numCols} chartType={evidence.chartType} color={color} />
        )}
      </div>

      <button
        className="flex w-full items-center gap-1.5 border-t px-3 py-1.5 text-left text-[10px] font-medium uppercase tracking-wider text-faint transition-colors hover:text-dim"
        style={{ borderColor: "var(--border)" }}
        onClick={() => setSqlOpen((o) => !o)}
      >
        <span className="inline-block transition-transform" style={{ transform: sqlOpen ? "rotate(90deg)" : "none" }}>
          ▸
        </span>
        SQL the agent wrote
      </button>
      {sqlOpen && (
        <pre
          className="max-h-36 overflow-auto whitespace-pre-wrap rounded-b-lg px-3 py-2 font-mono text-[10px] leading-relaxed"
          style={{ background: "var(--bg)", color: "#6ee7b7" }}
        >
          {evidence.sql}
        </pre>
      )}
    </div>
  );
}

function StatView({
  rows, numCol, labelCol, color,
}: { rows: Record<string, unknown>[]; numCol: string; labelCol?: string; color: string }) {
  const v = Number(rows[0][numCol]);
  return (
    <div className="flex h-40 flex-col items-center justify-center">
      <div className="font-mono text-4xl font-semibold tabular-nums" style={{ color }}>
        {Intl.NumberFormat("en", { maximumFractionDigits: 1, notation: v > 99999 ? "compact" : "standard" }).format(v)}
      </div>
      <div className="mt-1 text-xs text-faint">
        {numCol}
        {labelCol ? ` · ${rows[0][labelCol]}` : ""}
      </div>
    </div>
  );
}

function EventList({
  rows, xCol, color,
}: { rows: Record<string, unknown>[]; xCol: string; color: string }) {
  return (
    <div className="max-h-48 space-y-1.5 overflow-y-auto py-1">
      {rows.slice(0, 12).map((r, i) => {
        const rest = Object.entries(r).filter(([k]) => k !== xCol);
        return (
          <div key={i} className="flex gap-2 text-[11px] leading-snug">
            <span className="shrink-0 font-mono tabular-nums text-faint">{shortTs(r[xCol])}</span>
            <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />
            <span className="text-dim">
              {rest.map(([, v]) => String(v)).join(" · ")}
            </span>
          </div>
        );
      })}
      {rows.length > 12 && (
        <div className="text-[10px] text-faint">+{rows.length - 12} more</div>
      )}
    </div>
  );
}

function HeatmapView({
  rows, xCol, yCol, vCol,
}: { rows: Record<string, unknown>[]; xCol: string; yCol: string; vCol: string }) {
  const xs = Array.from(new Set(rows.map((r) => String(r[xCol]))));
  const ys = Array.from(new Set(rows.map((r) => String(r[yCol]))));
  const max = Math.max(...rows.map((r) => Number(r[vCol])));
  const option = {
    backgroundColor: "transparent",
    grid: { left: 70, right: 12, top: 8, bottom: 44 },
    tooltip: { backgroundColor: "#171a22", borderColor: "#23262f", textStyle: { color: "#e6e8ee", fontSize: 11 } },
    xAxis: { type: "category", data: xs.map(shortTs), axisLabel: { color: "#5c6370", fontSize: 8, rotate: 40 } },
    yAxis: { type: "category", data: ys, axisLabel: { color: "#9aa1af", fontSize: 9 } },
    visualMap: {
      min: 0, max, show: false,
      inRange: { color: ["#12141a", "#1d4ed8", "#f5c518", "#f87171"] },
    },
    series: [{
      type: "heatmap",
      data: rows.map((r) => [xs.indexOf(String(r[xCol])), ys.indexOf(String(r[yCol])), Number(r[vCol])]),
    }],
  };
  return <ReactECharts option={option} style={{ height: 190 }} notMerge />;
}

function SeriesChart({
  rows, xCol, numCols, chartType, color,
}: {
  rows: Record<string, unknown>[]; xCol: string; numCols: string[];
  chartType: string; color: string;
}) {
  const shown = numCols.slice(0, 4);
  const option = {
    backgroundColor: "transparent",
    grid: { left: 48, right: 12, top: shown.length > 1 ? 26 : 12, bottom: 42 },
    tooltip: { trigger: "axis", backgroundColor: "#171a22", borderColor: "#23262f", textStyle: { color: "#e6e8ee", fontSize: 11 } },
    legend: shown.length > 1 ? { top: 0, textStyle: { color: "#9aa1af", fontSize: 10 } } : undefined,
    xAxis: {
      type: "category",
      data: rows.map((r) => shortTs(r[xCol])),
      axisLabel: { color: "#5c6370", fontSize: 9, rotate: 30 },
      axisLine: { lineStyle: { color: "#23262f" } },
    },
    yAxis: {
      type: "value",
      axisLabel: { color: "#5c6370", fontSize: 9 },
      splitLine: { lineStyle: { color: "#1a1d25" } },
    },
    series: shown.map((c, i) => ({
      name: c,
      type: chartType === "bar" ? "bar" : "line",
      smooth: true,
      showSymbol: false,
      data: rows.map((r) => Number(r[c])),
      lineStyle: { width: 2 },
      itemStyle: { color: i === 0 ? color : SERIES_PALETTE[i % SERIES_PALETTE.length] },
      areaStyle: chartType === "line" && i === 0 ? { opacity: 0.12 } : undefined,
    })),
  };
  return <ReactECharts option={option} style={{ height: 190 }} notMerge />;
}
