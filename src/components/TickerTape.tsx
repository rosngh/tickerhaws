"use client";

import { useEffect, useState } from "react";
import { useBinanceLive } from "@/lib/liveStream";

type Tick = {
  symbol: string;
  name: string;
  last: number;
  pct: number;
  live: boolean;
};

const WS_SYMBOL: Record<string, string> = { BTC: "BTCUSDT", ETH: "ETHUSDT" };

function fmtPrice(symbol: string, v: number): string {
  if (symbol === "EURUSD") return v.toFixed(4);
  if (symbol === "USDRUB" || symbol === "US10Y" || symbol === "VIX") return v.toFixed(2);
  return Intl.NumberFormat("en", {
    minimumFractionDigits: v >= 1000 ? 0 : 2,
    maximumFractionDigits: v >= 1000 ? 0 : 2,
  }).format(v);
}

/** News-style scrolling price ribbon — BTC/ETH tick in real time via websocket. */
export default function TickerTape() {
  const [ticks, setTicks] = useState<Tick[]>([]);
  const { prices } = useBinanceLive();

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch("/api/ticker");
        const { ticks: t } = await r.json();
        if (alive && Array.isArray(t)) setTicks(t);
      } catch {
        // tape stays empty; non-critical
      }
    };
    load();
    const iv = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(iv); };
  }, []);

  if (ticks.length === 0) return null;

  const Tape = () => (
    <>
      {ticks.map((t) => {
        // Websocket override: BTC/ETH tick live, everything else is daily bars.
        const ws = WS_SYMBOL[t.symbol] ? prices[WS_SYMBOL[t.symbol]] : undefined;
        const last = ws?.price ?? t.last;
        const pct = ws ? (ws.price / ws.open24h - 1) * 100 : t.pct;
        const isLive = ws != null || t.live;
        const up = pct >= 0;
        const priceColor =
          ws?.dir === 1 ? "var(--tr-green)" : ws?.dir === -1 ? "var(--red)" : "var(--text)";
        return (
          <span key={t.symbol} className="mx-4 inline-flex items-baseline gap-1.5 font-mono text-[11px]">
            {isLive && (
              <span className="relative -top-px inline-block h-1.5 w-1.5 rounded-full" style={{ background: "var(--tr-green)" }} />
            )}
            <span className="font-semibold tracking-wide text-dim">{t.symbol}</span>
            <span className="tabular-nums transition-colors duration-300" style={{ color: priceColor }}>
              {fmtPrice(t.symbol, last)}
            </span>
            <span className="tabular-nums" style={{ color: up ? "var(--tr-green)" : "var(--red)" }}>
              {up ? "▲" : "▼"} {Math.abs(pct).toFixed(2)}%
            </span>
          </span>
        );
      })}
    </>
  );

  return (
    <div
      aria-hidden
      className="ticker-tape relative overflow-hidden border-b"
      style={{ borderColor: "var(--border)", background: "#0d0e12" }}
    >
      <div className="ticker-track flex w-max items-center py-1.5">
        <Tape />
        <Tape />
      </div>
    </div>
  );
}
