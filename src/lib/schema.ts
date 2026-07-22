/**
 * ClickHouse DDL for TickerHAWS — the market anomaly war room.
 * Two layers:
 *  1. Domain data the specialist agents investigate:
 *     - bars: daily OHLCV for equities, commodities, FX, indices, crypto (real Yahoo Finance data, 2019 → today)
 *     - klines: minute-level crypto bars (real Binance data) around major event windows
 *     - news_events: curated world events the news agent correlates against
 *  2. The swarm's own telemetry (agent_events) — powers the live graph + replay
 */
export const DDL: string[] = [
  `CREATE DATABASE IF NOT EXISTS market`,

  `CREATE TABLE IF NOT EXISTS market.bars (
    ts          DateTime,
    symbol      LowCardinality(String),
    name        LowCardinality(String),
    asset_class LowCardinality(String),
    open        Float64,
    high        Float64,
    low         Float64,
    close       Float64,
    volume      Float64
  ) ENGINE = MergeTree ORDER BY (symbol, ts)`,

  `CREATE TABLE IF NOT EXISTS market.klines (
    ts     DateTime,
    symbol LowCardinality(String),
    open   Float64,
    high   Float64,
    low    Float64,
    close  Float64,
    volume Float64,
    trades UInt32
  ) ENGINE = MergeTree ORDER BY (symbol, ts)`,

  `CREATE TABLE IF NOT EXISTS market.news_events (
    ts       DateTime,
    headline String,
    category LowCardinality(String),
    region   LowCardinality(String),
    detail   String
  ) ENGINE = MergeTree ORDER BY ts`,

  `CREATE TABLE IF NOT EXISTS market.agent_events (
    run_id     String,
    ts         DateTime64(3),
    agent      LowCardinality(String),
    event_type LowCardinality(String),
    payload    String,
    confidence Float32
  ) ENGINE = MergeTree ORDER BY (run_id, ts)`,
];

/** Schema description given to the LLM agents so they can write SQL. */
export const SCHEMA_FOR_AGENTS = `
Database: market (ClickHouse). All data is REAL public market data.

market.bars(ts DateTime, symbol String, name String, asset_class String['equity','commodity','fx','index','rates','crypto'], open Float64, high Float64, low Float64, close Float64, volume Float64)
  -- Daily OHLCV bars, ~2019-01-01 to today. One row per instrument per trading day.
  -- Symbols: WHEAT (wheat futures), BRENT (Brent crude), WTI (WTI crude, went NEGATIVE in Apr 2020), NATGAS (Henry Hub), GOLD,
  --          USDRUB (rouble per USD), EURUSD, SP500 (S&P 500), VIX (volatility index), US10Y (10-year Treasury yield),
  --          LMT (Lockheed Martin), RTX (RTX/Raytheon), TSLA (Tesla), DJT (Trump Media, trades since Mar 2024), BTC (Bitcoin), ETH (Ethereum).
  -- volume is 0 for fx/rates/index instruments that don't report it (USDRUB, EURUSD, US10Y, VIX).

market.klines(ts DateTime, symbol String['BTCUSDT','ETHUSDT'], open Float64, high Float64, low Float64, close Float64, volume Float64, trades UInt32)
  -- MINUTE-level crypto bars (Binance), only for major event months (e.g. Feb-Mar 2022, Aug 2024, Nov 2024, Apr 2025). Hundreds of thousands of rows — always aggregate.

market.news_events(ts DateTime, headline String, category String['geopolitics','elections','monetary','banking','pandemic','trade'], region String, detail String)
  -- Curated timeline of major world events (COVID crash, Russia invades Ukraine, SVB collapse, 2024 US election, 2025 tariffs, ...).

Useful ClickHouse idioms:
  daily return: close / nullIf(lagInFrame(close) OVER (PARTITION BY symbol ORDER BY ts), 0) - 1  -- ALWAYS nullIf: lagInFrame defaults to 0 at frame start
  rolling stats: AVG/stddevPop OVER (PARTITION BY symbol ORDER BY ts ROWS BETWEEN 30 PRECEDING AND 1 PRECEDING)
  z-score of volume/returns vs a trailing window is the standard anomaly test.
Timestamps are UTC. Only SELECT queries are allowed. Always aggregate or filter to windows — never return raw rows unbounded. LIMIT 200 max.
`;

/**
 * Appended to the agent prompt only when the OLTP layer (Postgres) is
 * configured — market.investigations_pg is a live PostgreSQL-engine table.
 */
export const PG_BRIDGE_SCHEMA = `
market.investigations_pg(run_id String, question String, source String['manual','sentinel'], status String['running','done'], verdict Nullable(String), confidence Nullable(Float32), cost_usd Nullable(Float32), started_at DateTime64)
  -- The war room's MEMORY: past investigations and their verdicts. This is a LIVE view into the
  -- transactional Postgres registry via ClickHouse's PostgreSQL engine (OLTP joined from OLAP).
  -- Use it to check whether a similar anomaly was already investigated and what the verdict was.
`;
