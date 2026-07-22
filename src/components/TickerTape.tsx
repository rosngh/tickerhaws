"use client";

import { useEffect, useState } from "react";

type Tick = {
  symbol: string;
  name: string;
  last: number;
  pct: number;
  live: boolean;
};

function fmtPrice(symbol: string, v: number): string {
  if (symbol === "EURUSD") return v.toFixed(4);
  if (symbol === "USDRUB" || symbol === "US10Y" || symbol === "VIX") return v.toFixed(2);
  return Intl.NumberFormat("en", {
    minimumFractionDigits: v >= 1000 ? 0 : 2,
    maximumFractionDigits: v >= 1000 ? 0 : 2,
  }).format(v);
}

/** News-style scrolling price ribbon under the top bar. */
export default function TickerTape() {
  const [ticks, setTicks] = useState<Tick[]>([]);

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
        const up = t.pct >= 0;
        return (
          <span key={t.symbol} className="mx-4 inline-flex items-baseline gap-1.5 font-mono text-[11px]">
            {t.live && (
              <span className="relative -top-px inline-block h-1.5 w-1.5 rounded-full" style={{ background: "var(--tr-green)" }} />
            )}
            <span className="font-semibold tracking-wide text-dim">{t.symbol}</span>
            <span className="tabular-nums text-ink">{fmtPrice(t.symbol, t.last)}</span>
            <span className="tabular-nums" style={{ color: up ? "var(--tr-green)" : "var(--red)" }}>
              {up ? "▲" : "▼"} {Math.abs(t.pct).toFixed(2)}%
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
