"use client";

import ReactECharts from "echarts-for-react";
import { useBinanceLive } from "@/lib/liveStream";

const PANELS = [
  { symbol: "BTCUSDT", label: "Bitcoin", short: "BTC", color: "#f5c518" },
  { symbol: "ETHUSDT", label: "Ethereum", short: "ETH", color: "#5b8def" },
];

/** Live trading-floor panel: streaming prices + 2h of 1m closes, tick by tick. */
export default function LiveTape() {
  const { prices, series, connected } = useBinanceLive();

  return (
    <section className="panel fade-up">
      <div className="panel-header">
        <span className="micro-label">Live tape</span>
        <span className="flex items-center gap-1.5 text-[11px]" style={{ color: connected ? "var(--tr-green)" : "var(--text-faint)" }}>
          <span className="pulse-dot" style={{ background: connected ? "var(--tr-green)" : "var(--text-faint)" }} />
          {connected ? "streaming" : "connecting…"}
        </span>
        <span className="ml-auto text-[11px] text-faint">Binance websocket · tick-by-tick · last 2h of 1m bars</span>
      </div>
      <div className="grid grid-cols-1 gap-0 md:grid-cols-2">
        {PANELS.map((p, i) => {
          const live = prices[p.symbol];
          const pts = series[p.symbol] ?? [];
          const pct = live ? (live.price / live.open24h - 1) * 100 : null;
          const dirColor = live?.dir === 1 ? "var(--tr-green)" : live?.dir === -1 ? "var(--red)" : "var(--text)";
          const first = pts[0]?.close;
          const last = pts[pts.length - 1]?.close;
          const sessionUp = first != null && last != null ? last >= first : true;
          const lineColor = sessionUp ? "#28f5a4" : "#f87171";

          const option = {
            backgroundColor: "transparent",
            animation: false,
            grid: { left: 8, right: 54, top: 8, bottom: 20 },
            tooltip: {
              trigger: "axis",
              backgroundColor: "#171a22",
              borderColor: "#23262f",
              textStyle: { color: "#e6e8ee", fontSize: 11 },
              valueFormatter: (v: number) => `$${Number(v).toLocaleString()}`,
            },
            xAxis: {
              type: "category",
              data: pts.map((x) =>
                new Date(x.ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
              ),
              axisLabel: { color: "#5c6370", fontSize: 9, interval: 29 },
              axisLine: { lineStyle: { color: "#23262f" } },
              axisTick: { show: false },
            },
            yAxis: {
              type: "value",
              position: "right",
              scale: true,
              axisLabel: {
                color: "#5c6370",
                fontSize: 9,
                formatter: (v: number) => (v >= 10000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0)),
              },
              splitLine: { lineStyle: { color: "#1a1d25" } },
            },
            series: [
              {
                type: "line",
                data: pts.map((x) => x.close),
                showSymbol: false,
                smooth: true,
                lineStyle: { width: 1.5, color: lineColor },
                areaStyle: {
                  color: {
                    type: "linear", x: 0, y: 0, x2: 0, y2: 1,
                    colorStops: [
                      { offset: 0, color: `${lineColor}33` },
                      { offset: 1, color: `${lineColor}00` },
                    ],
                  },
                },
              },
            ],
          };

          return (
            <div
              key={p.symbol}
              className={i === 0 ? "border-b md:border-b-0 md:border-r" : ""}
              style={{ borderColor: "var(--border)" }}
            >
              <div className="flex items-baseline gap-3 px-4 pt-3">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
                  <span className="text-xs font-semibold tracking-wide text-dim">{p.short}</span>
                  <span className="hidden text-[10px] text-faint sm:inline">{p.label}</span>
                </span>
                <span
                  className="font-mono text-2xl font-semibold tabular-nums tracking-tight transition-colors duration-200"
                  style={{ color: dirColor }}
                >
                  {live ? `$${live.price.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}
                </span>
                {pct != null && (
                  <span
                    className="font-mono text-xs tabular-nums"
                    style={{ color: pct >= 0 ? "var(--tr-green)" : "var(--red)" }}
                  >
                    {pct >= 0 ? "▲" : "▼"} {Math.abs(pct).toFixed(2)}% 24h
                  </span>
                )}
              </div>
              {pts.length > 1 ? (
                <ReactECharts option={option} style={{ height: 150 }} />
              ) : (
                <div className="shimmer mx-4 my-3 h-[126px] rounded-lg" />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
