import { tasks } from "@trigger.dev/sdk";
import { query, insert, logAgentEvent } from "@/lib/clickhouse";
import {
  getSentinelConfig,
  sentinelInCooldown,
  registerInvestigation,
  pgEnabled,
} from "@/lib/pg";

/**
 * Live market layer — free, keyless Binance public data endpoint.
 *  1. poll: append the freshest 1m klines for BTC/ETH to market.klines
 *  2. sentinel: z-score scan the latest closed bars vs a trailing window
 *  3. on breach: auto-trigger the market-investigate swarm (with a cooldown)
 * This is the "who asks the question" flip: with live data the system raises
 * its own hand instead of waiting for a human.
 */

const LIVE_ENDPOINT = "https://data-api.binance.vision/api/v3/klines";
const PAIRS = ["BTCUSDT", "ETHUSDT"];

export type ScanOptions = {
  /** volume z-score threshold (1m bars are noisy — default 6) */
  volZ?: number;
  /** absolute-return z-score threshold */
  retZ?: number;
};

export type ScanResult = {
  inserted: Record<string, number>;
  scans: {
    symbol: string;
    ts: string;
    close: number;
    volZ: number | null;
    retZ: number | null;
    anomalous: boolean;
  }[];
  triggeredRunId?: string;
  triggeredQuestion?: string;
  cooldownActive?: boolean;
  disabled?: boolean;
};

function fmt(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
}

/** Append the freshest klines for one pair (dedupes against what's stored). */
async function pollPair(pair: string): Promise<number> {
  const [{ maxTs }] = await query<{ maxTs: string | null }>(
    `SELECT toUnixTimestamp(max(ts)) AS maxTs FROM klines WHERE symbol = '${pair}'`,
  );
  // Fetch the most recent 1000 bars (~16h). Historical dumps may end months
  // ago — we deliberately append past that gap rather than backfill it.
  const url = `${LIVE_ENDPOINT}?symbol=${pair}&interval=1m&limit=1000`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Binance live ${pair}: HTTP ${res.status}`);
  const klines = (await res.json()) as (string | number)[][];
  // Keep only bars newer than what's stored; drop the still-open final bar.
  const nowMs = Date.now();
  const storedMaxMs = maxTs ? Number(maxTs) * 1000 : 0;
  const rows = klines
    .filter((k) => Number(k[6]) < nowMs && Number(k[0]) > storedMaxMs)
    .map((k) => ({
      ts: fmt(Number(k[0])),
      symbol: pair,
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
      trades: Number(k[8]),
    }));
  await insert("klines", rows);
  return rows.length;
}

/** Z-score the latest closed bar vs the trailing 4 hours. */
async function scanPair(symbol: string) {
  const rows = await query<{
    ts: string;
    close: number;
    volZ: number | null;
    retZ: number | null;
  }>(`
    WITH returns AS (
      SELECT ts, close, volume,
        abs(close / nullIf(lagInFrame(close) OVER (ORDER BY ts), 0) - 1) AS aret
      FROM klines
      WHERE symbol = '${symbol}' AND ts > now() - INTERVAL 5 HOUR
    ),
    stats AS (
      SELECT ts, close, volume, aret,
        avg(volume) OVER trail AS vol_avg,
        stddevPop(volume) OVER trail AS vol_std,
        avg(aret) OVER trail AS ret_avg,
        stddevPop(aret) OVER trail AS ret_std
      FROM returns
      WINDOW trail AS (ORDER BY ts ROWS BETWEEN 240 PRECEDING AND 1 PRECEDING)
    )
    SELECT toString(ts) AS ts, close,
      round((volume - vol_avg) / nullIf(vol_std, 0), 2) AS volZ,
      round((aret - ret_avg) / nullIf(ret_std, 0), 2) AS retZ
    FROM stats ORDER BY ts DESC LIMIT 1`);
  return rows[0] ?? null;
}

export async function pollAndScan(opts: ScanOptions = {}): Promise<ScanResult> {
  // Thresholds + cooldown are OLTP state: read live from Postgres, so a risk
  // desk can retune the sentinel with one UPDATE — explicit overrides win.
  const config = await getSentinelConfig();
  const volThreshold = opts.volZ ?? config.volZ;
  const retThreshold = opts.retZ ?? config.retZ;
  if (!config.enabled && opts.volZ == null && opts.retZ == null) {
    return { inserted: {}, scans: [], disabled: true };
  }

  const inserted: Record<string, number> = {};
  for (const pair of PAIRS) {
    inserted[pair] = await pollPair(pair);
  }

  const scans: ScanResult["scans"] = [];
  for (const pair of PAIRS) {
    const s = await scanPair(pair);
    if (!s) continue;
    scans.push({
      symbol: pair,
      ts: s.ts,
      close: Number(s.close),
      volZ: s.volZ == null ? null : Number(s.volZ),
      retZ: s.retZ == null ? null : Number(s.retZ),
      anomalous:
        (s.volZ != null && Number(s.volZ) >= volThreshold) ||
        (s.retZ != null && Number(s.retZ) >= retThreshold),
    });
  }

  const breach = scans.find((s) => s.anomalous);
  if (!breach) return { inserted, scans };

  // Cooldown: don't re-trigger while a recent auto-investigation is fresh.
  // OLTP-first (indexed point query on the investigations registry), with a
  // ClickHouse fallback when the Postgres layer isn't configured.
  if (pgEnabled()) {
    if (await sentinelInCooldown(config.cooldownMinutes)) {
      return { inserted, scans, cooldownActive: true };
    }
  } else {
    const [{ recent }] = await query<{ recent: string }>(`
      SELECT count() AS recent FROM agent_events
      WHERE agent = 'sentinel' AND ts > now() - INTERVAL ${config.cooldownMinutes} MINUTE`);
    if (Number(recent) > 0) {
      return { inserted, scans, cooldownActive: true };
    }
  }

  const question =
    `LIVE ALERT: ${breach.symbol} just printed an anomalous 1-minute bar at ${breach.ts} UTC ` +
    `(volume z-score ${breach.volZ}, return z-score ${breach.retZ}, price ${breach.close}). ` +
    `Investigate what is happening right now: how unusual is this vs recent hours, is it price-led or volume-led, ` +
    `and does it resemble any historical event signature in the data?`;

  const handle = await tasks.trigger("market-investigate", { question });

  // Register in the OLTP registry (row will be UPDATEd when the verdict lands)
  // and in the OLAP telemetry (glass-box event stream) — both layers, one run.
  await registerInvestigation({ runId: handle.id, question, source: "sentinel" });
  await logAgentEvent({
    run_id: handle.id,
    agent: "sentinel",
    event_type: "spawned",
    payload: { auto: true, symbol: breach.symbol, volZ: breach.volZ, retZ: breach.retZ, question },
  });

  return { inserted, scans, triggeredRunId: handle.id, triggeredQuestion: question };
}
