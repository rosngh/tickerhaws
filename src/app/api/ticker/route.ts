import { NextResponse } from "next/server";
import { query } from "@/lib/clickhouse";

export const dynamic = "force-dynamic";

const ORDER = [
  "BTC", "ETH", "SP500", "VIX", "WTI", "BRENT", "NATGAS", "GOLD",
  "WHEAT", "USDRUB", "EURUSD", "US10Y", "LMT", "RTX", "TSLA", "DJT",
];

/**
 * GET /api/ticker — latest price + change per instrument for the tape.
 * Base: last two daily closes from market.bars. BTC/ETH are overridden with
 * the freshest minute kline when the live poller has recent data.
 */
export async function GET() {
  const bars = await query<{
    symbol: string;
    name: string;
    last: number;
    prev: number;
  }>(`
    WITH ranked AS (
      SELECT symbol, name, ts, close,
             row_number() OVER (PARTITION BY symbol ORDER BY ts DESC) AS rn
      FROM bars
    )
    SELECT a.symbol AS symbol, a.name AS name, a.close AS last, b.close AS prev
    FROM ranked a
    INNER JOIN ranked b ON a.symbol = b.symbol AND b.rn = 2
    WHERE a.rn = 1`);

  const live = await query<{ symbol: string; close: number; age: string }>(`
    SELECT symbol, argMax(close, ts) AS close,
           toString(dateDiff('minute', max(ts), now())) AS age
    FROM klines GROUP BY symbol`);

  const liveMap = new Map(
    live.map((l) => [l.symbol.replace("USDT", ""), { close: Number(l.close), age: Number(l.age) }]),
  );

  const ticks = bars
    .map((b) => {
      const lv = liveMap.get(b.symbol);
      const isLive = lv != null && lv.age <= 15;
      const last = isLive ? lv.close : Number(b.last);
      const prev = Number(b.prev);
      return {
        symbol: b.symbol,
        name: b.name,
        last,
        pct: prev > 0 ? (last / prev - 1) * 100 : 0,
        live: isLive,
      };
    })
    .sort((a, b) => ORDER.indexOf(a.symbol) - ORDER.indexOf(b.symbol));

  return NextResponse.json({ ticks });
}
