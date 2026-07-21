/**
 * Sanity check: do the ingested bars actually show the anomalies the agents
 * should find? npx tsx --env-file=.env.local scripts/verify-data.ts
 */
import { query } from "../src/lib/clickhouse";

async function main() {
  const invasionMoves = await query(`
    WITH r AS (
      SELECT symbol, ts, close,
             close / nullIf(lagInFrame(close) OVER (PARTITION BY symbol ORDER BY ts), 0) - 1 AS ret
      FROM bars WHERE ts BETWEEN '2022-02-18' AND '2022-03-09'
    )
    SELECT symbol, round(max(ret) * 100, 1) AS max_daily_gain_pct
    FROM r GROUP BY symbol ORDER BY max_daily_gain_pct DESC LIMIT 6`);
  console.log("Biggest daily gains around invasion (Feb 18 - Mar 9 2022):", invasionMoves);

  const electionBtc = await query(`
    SELECT toDate(ts) AS d, round(min(close),0) AS lo, round(max(close),0) AS hi, round(sum(volume),0) AS vol
    FROM klines WHERE symbol = 'BTCUSDT' AND ts BETWEEN '2024-11-05' AND '2024-11-07'
    GROUP BY d ORDER BY d`);
  console.log("BTC minute-data around 2024 election:", electionBtc);

  const wtiNegative = await query(`
    SELECT toDate(ts) AS d, round(low, 2) AS low FROM bars
    WHERE symbol = 'WTI' ORDER BY low ASC LIMIT 2`);
  console.log("WTI lowest lows ever (should be negative, Apr 2020):", wtiNegative);

  const volSpike = await query(`
    WITH v AS (
      SELECT symbol, ts, volume,
             avg(volume) OVER (PARTITION BY symbol ORDER BY ts ROWS BETWEEN 30 PRECEDING AND 1 PRECEDING) AS avg30
      FROM bars WHERE volume > 0
    )
    SELECT symbol, toDate(ts) AS d, round(volume / avg30, 1) AS vol_z
    FROM v WHERE avg30 > 0 ORDER BY vol_z DESC LIMIT 5`);
  console.log("Top volume spikes vs 30-day avg (all history):", volSpike);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
