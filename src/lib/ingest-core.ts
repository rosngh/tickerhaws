import { createClient } from "@clickhouse/client";
import { unzipSync } from "fflate";
import { insert } from "@/lib/clickhouse";
import { DDL } from "@/lib/schema";
import { ensurePgBridge } from "@/lib/pg-bridge";

/**
 * Ingests REAL public market data into ClickHouse:
 *  - Daily OHLCV bars from Yahoo Finance (2019 → today) for 16 instruments
 *    across commodities, FX, indices, rates, equities and crypto.
 *  - Minute-level BTC/ETH klines from Binance public data dumps for major
 *    event months (invasion of Ukraine, yen carry unwind, US election, tariffs).
 *  - A curated news_events timeline the news agent correlates against.
 */

const UA = { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" };

export const INSTRUMENTS: {
  yahoo: string;
  symbol: string;
  name: string;
  cls: "equity" | "commodity" | "fx" | "index" | "rates" | "crypto";
}[] = [
  { yahoo: "ZW=F", symbol: "WHEAT", name: "Wheat Futures (CBOT)", cls: "commodity" },
  { yahoo: "BZ=F", symbol: "BRENT", name: "Brent Crude Oil", cls: "commodity" },
  { yahoo: "CL=F", symbol: "WTI", name: "WTI Crude Oil", cls: "commodity" },
  { yahoo: "NG=F", symbol: "NATGAS", name: "Natural Gas (Henry Hub)", cls: "commodity" },
  { yahoo: "GC=F", symbol: "GOLD", name: "Gold Futures", cls: "commodity" },
  { yahoo: "RUB=X", symbol: "USDRUB", name: "Russian Rouble per USD", cls: "fx" },
  { yahoo: "EURUSD=X", symbol: "EURUSD", name: "Euro / US Dollar", cls: "fx" },
  { yahoo: "^GSPC", symbol: "SP500", name: "S&P 500 Index", cls: "index" },
  { yahoo: "^VIX", symbol: "VIX", name: "CBOE Volatility Index", cls: "index" },
  { yahoo: "^TNX", symbol: "US10Y", name: "US 10-Year Treasury Yield", cls: "rates" },
  { yahoo: "LMT", symbol: "LMT", name: "Lockheed Martin", cls: "equity" },
  { yahoo: "RTX", symbol: "RTX", name: "RTX Corp (Raytheon)", cls: "equity" },
  { yahoo: "TSLA", symbol: "TSLA", name: "Tesla", cls: "equity" },
  { yahoo: "DJT", symbol: "DJT", name: "Trump Media & Technology", cls: "equity" },
  { yahoo: "BTC-USD", symbol: "BTC", name: "Bitcoin", cls: "crypto" },
  { yahoo: "ETH-USD", symbol: "ETH", name: "Ethereum", cls: "crypto" },
];

/** Event months worth minute-level crypto data (Binance monthly 1m dumps). */
const KLINE_MONTHS = ["2022-02", "2022-03", "2024-08", "2024-11", "2025-04"];
const KLINE_PAIRS = ["BTCUSDT", "ETHUSDT"];

const BARS_START_UTC = Date.UTC(2019, 0, 1) / 1000;

/** Curated market-moving events — what the news agent joins anomalies against. */
const NEWS_EVENTS: {
  ts: string;
  headline: string;
  category: "geopolitics" | "elections" | "monetary" | "banking" | "pandemic" | "trade";
  region: string;
  detail: string;
}[] = [
  { ts: "2020-02-20 14:30:00", headline: "COVID-19 global selloff begins", category: "pandemic", region: "Global", detail: "Markets begin fastest 30% drawdown in history as COVID-19 spreads beyond China." },
  { ts: "2020-03-09 13:30:00", headline: "Oil price war Black Monday", category: "geopolitics", region: "Global", detail: "Saudi-Russia price war + COVID panic; S&P circuit breaker triggered, oil -25% in a day." },
  { ts: "2020-04-20 18:00:00", headline: "WTI crude settles negative for first time in history", category: "geopolitics", region: "US", detail: "May WTI contract settles at -$37.63 as storage at Cushing runs out." },
  { ts: "2021-01-06 19:00:00", headline: "US Capitol riot", category: "elections", region: "US", detail: "Certification of the 2020 election disrupted; markets largely shrug." },
  { ts: "2022-02-24 03:00:00", headline: "Russia launches full-scale invasion of Ukraine", category: "geopolitics", region: "Europe", detail: "War begins; wheat, energy and defense stocks surge, rouble collapses, risk assets sell off." },
  { ts: "2022-02-26 20:00:00", headline: "Western allies cut Russian banks from SWIFT", category: "geopolitics", region: "Europe", detail: "Sanctions escalation over the weekend; rouble crashes ~30% at Monday open." },
  { ts: "2022-03-08 15:00:00", headline: "US bans Russian oil imports", category: "geopolitics", region: "US", detail: "Brent trades near $130, highest since 2008; wheat limit-up for days." },
  { ts: "2022-06-15 18:00:00", headline: "Fed hikes 75bp, largest since 1994", category: "monetary", region: "US", detail: "Aggressive tightening cycle repricing; yields spike, growth stocks fall." },
  { ts: "2023-03-10 16:00:00", headline: "Silicon Valley Bank collapses", category: "banking", region: "US", detail: "Second-largest US bank failure; regional banks crater, yields plunge on flight to safety." },
  { ts: "2023-10-07 06:30:00", headline: "Hamas attack on Israel", category: "geopolitics", region: "Middle East", detail: "War in Gaza begins; oil and defense stocks bid, brief risk-off." },
  { ts: "2024-08-05 00:00:00", headline: "Yen carry-trade unwind triggers global selloff", category: "monetary", region: "Japan", detail: "BOJ hike + weak US jobs; Nikkei -12% in a day, VIX spikes above 60 pre-market, crypto flash-crashes." },
  { ts: "2024-11-05 12:00:00", headline: "US presidential election day", category: "elections", region: "US", detail: "Trump vs Harris; markets position for result overnight." },
  { ts: "2024-11-06 08:00:00", headline: "Trump wins 2024 US election", category: "elections", region: "US", detail: "Decisive win; Bitcoin rips to all-time highs, DJT and TSLA surge, yields jump, banks rally." },
  { ts: "2025-01-20 17:00:00", headline: "Trump inaugurated, day-one executive orders", category: "elections", region: "US", detail: "Tariff threats and crypto-friendly signals; volatile session." },
  { ts: "2025-04-02 20:00:00", headline: "'Liberation Day' sweeping tariffs announced", category: "trade", region: "Global", detail: "Reciprocal tariffs on nearly all trading partners; S&P drops ~12% over four sessions, VIX >50." },
  { ts: "2025-04-09 17:30:00", headline: "90-day tariff pause announced", category: "trade", region: "Global", detail: "S&P 500 +9.5%, third-largest one-day gain since WWII; historic squeeze." },
];

function fmtDate(epochSec: number): string {
  return new Date(epochSec * 1000).toISOString().slice(0, 19).replace("T", " ");
}

/** Fetch daily bars for one instrument from the Yahoo chart API. */
async function fetchYahooDaily(inst: (typeof INSTRUMENTS)[number]) {
  const now = Math.floor(Date.now() / 1000);
  const url =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(inst.yahoo)}` +
    `?period1=${BARS_START_UTC}&period2=${now}&interval=1d`;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`Yahoo ${inst.yahoo}: HTTP ${res.status}`);
  const json = (await res.json()) as {
    chart: {
      result?: {
        timestamp?: number[];
        indicators: { quote: { open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }[] };
      }[];
      error?: { code: string; description: string } | null;
    };
  };
  const r = json.chart.result?.[0];
  if (!r?.timestamp) throw new Error(`Yahoo ${inst.yahoo}: ${json.chart.error?.code ?? "no data"}`);
  const q = r.indicators.quote[0];
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < r.timestamp.length; i++) {
    const close = q.close[i];
    if (close == null) continue; // holidays / gaps
    rows.push({
      ts: fmtDate(r.timestamp[i]),
      symbol: inst.symbol,
      name: inst.name,
      asset_class: inst.cls,
      open: q.open[i] ?? close,
      high: q.high[i] ?? close,
      low: q.low[i] ?? close,
      close,
      volume: q.volume[i] ?? 0,
    });
  }
  return rows;
}

/** Fetch + unzip one Binance monthly 1m kline dump, return insert rows. */
async function fetchBinanceMonth(pair: string, month: string) {
  const url = `https://data.binance.vision/data/spot/monthly/klines/${pair}/1m/${pair}-1m-${month}.zip`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Binance ${pair} ${month}: HTTP ${res.status}`);
  const zipped = new Uint8Array(await res.arrayBuffer());
  const files = unzipSync(zipped);
  const csvName = Object.keys(files)[0];
  const csv = new TextDecoder().decode(files[csvName]);
  const rows: Record<string, unknown>[] = [];
  for (const line of csv.split("\n")) {
    if (!line) continue;
    const c = line.split(",");
    let openTime = Number(c[0]);
    if (!Number.isFinite(openTime)) continue; // header line, if any
    if (openTime > 1e14) openTime = Math.floor(openTime / 1000); // µs → ms (2025+ dumps)
    rows.push({
      ts: new Date(openTime).toISOString().slice(0, 19).replace("T", " "),
      symbol: pair,
      open: Number(c[1]),
      high: Number(c[2]),
      low: Number(c[3]),
      close: Number(c[4]),
      volume: Number(c[5]),
      trades: Number(c[8]),
    });
  }
  return rows;
}

/** Create schema and ingest everything. Idempotent: domain tables truncated first. */
export async function runIngest(log: (msg: string) => void) {
  const bootstrap = createClient({
    url: process.env.CLICKHOUSE_URL,
    username: process.env.CLICKHOUSE_USER ?? "default",
    password: process.env.CLICKHOUSE_PASSWORD,
  });
  for (const ddl of DDL) {
    await bootstrap.command({ query: ddl });
  }
  for (const t of ["bars", "klines", "news_events"]) {
    await bootstrap.command({ query: `TRUNCATE TABLE market.${t}` });
  }
  await bootstrap.close();
  log("Schema created (domain tables truncated)");

  // OLAP↔OLTP bridge (best-effort; project runs without the Postgres layer).
  try {
    await ensurePgBridge(log);
  } catch (err) {
    log(`PG bridge failed (non-fatal): ${err instanceof Error ? err.message : err}`);
  }

  // --- news events ---
  await insert("news_events", NEWS_EVENTS);
  log(`News events: ${NEWS_EVENTS.length} rows`);

  // --- daily bars (Yahoo) ---
  let barCount = 0;
  const failed: string[] = [];
  for (const inst of INSTRUMENTS) {
    try {
      const rows = await fetchYahooDaily(inst);
      await insert("bars", rows);
      barCount += rows.length;
      log(`bars: ${inst.symbol} ${rows.length} rows`);
    } catch (err) {
      failed.push(inst.symbol);
      log(`bars: ${inst.symbol} FAILED — ${err instanceof Error ? err.message : err}`);
    }
    await new Promise((r) => setTimeout(r, 400)); // be polite to Yahoo
  }

  // --- minute klines (Binance) ---
  let klineCount = 0;
  for (const pair of KLINE_PAIRS) {
    for (const month of KLINE_MONTHS) {
      try {
        const rows = await fetchBinanceMonth(pair, month);
        // chunked insert
        for (let i = 0; i < rows.length; i += 10_000) {
          await insert("klines", rows.slice(i, i + 10_000));
        }
        klineCount += rows.length;
        log(`klines: ${pair} ${month} ${rows.length} rows`);
      } catch (err) {
        log(`klines: ${pair} ${month} FAILED — ${err instanceof Error ? err.message : err}`);
      }
    }
  }

  return {
    bars: barCount,
    klines: klineCount,
    news_events: NEWS_EVENTS.length,
    failedSymbols: failed,
  };
}
