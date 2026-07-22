<p align="center">
  <img src="public/logo.svg" alt="TickerHAWS logo" width="96" height="96" />
</p>

# TickerHAWS

> **Trigger.dev × ClickHouse × AWS** — pronounced *"TickerHouse"*.
> A swarm of quant agents that investigates **real market anomalies**, visually.

Built for the [ClickHouse & Trigger.dev Summer Hackathon 2026](https://triggerdev.clickhouse.com/) — theme: **Beyond the Wall of Text**.

## What it is

Ask *"what happened to markets on Feb 24, 2022?"* and instead of a wall of text you get a **live, visual investigation** over **real market data**:

- A **Trigger.dev orchestrator** fans out four quant agents in parallel — **price action**, **volume**, **cross-asset correlation**, **news attribution** — each a Claude instance on **Amazon Bedrock** with a read-only ClickHouse SQL tool.
- Agents drop **rendered evidence** onto the board: return z-score charts, volume-spike bars, cross-asset heatmaps, event timelines.
- Agents **stake confidence** on competing hypotheses in a live market; a **critic agent** challenges weak findings and synthesizes one **verdict card**: what moved, by how much, and which real-world event caused it.
- **Glass-box agents:** every spawn, SQL query, evidence drop and confidence update is written to ClickHouse (`market.agent_events`), powering the live agent graph — and full replay of the investigation.

## The data is real

Ingested from public sources into ClickHouse (no API keys needed):

- **~31,500 daily OHLCV bars** (Yahoo Finance, 2019 → today) across 16 instruments: wheat, Brent, WTI, natural gas, gold, USDRUB, EURUSD, S&P 500, VIX, US 10Y yield, LMT, RTX, TSLA, DJT, BTC, ETH.
- **432,000 minute-level klines** (Binance public dumps) for BTC/ETH around major event months — the invasion of Ukraine, the Aug 2024 yen carry unwind, the 2024 US election, the Apr 2025 tariff shock.
- **A curated `news_events` timeline** (COVID crash, negative WTI, invasion, SVB, election night, tariffs…) that the news agent joins anomalies against.

The anomalies are genuinely in the data: the rouble's +27.7% collapse and wheat's +21.8% surge around the invasion, BTC ripping 67k→76k on 3× minute-volume through election night, WTI printing **-$40.32** in April 2020.

## Meaningful use of the stack

| Tool | How it's used |
|---|---|
| **ClickHouse** | Two layers: (1) real market data agents investigate — `bars`, `klines`, `news_events` (~465k rows), with agents writing window-function SQL (rolling z-scores, `lagInFrame` returns) themselves; (2) the swarm's own telemetry — `agent_events`, which the UI polls to render the live graph, confidence market and replay. |
| **Trigger.dev** | `market-investigate` orchestrator task fans out specialists with `batch.triggerByTaskAndWait`; each specialist is its own task with retries and max durations; `market-ingest` task pulls Yahoo + Binance data as a background job; a `market-live-poll` **cron sentinel** (every 5 min) appends fresh Binance klines, z-score scans the live tape, and auto-triggers the swarm on a breach — with a 30-min cooldown. |
| **AWS** | All agents run on Claude via **Amazon Bedrock**. |
| **Postgres (OLTP)** | Transactional app state lives in Postgres: `sentinel_config` (thresholds/cooldown, tuned with row UPDATEs) and the `investigations` registry (a row per swarm run — INSERTed at dispatch, UPDATEd with verdict + cost when the critic finishes). ClickHouse queries it **live** via its native PostgreSQL table engine (`market.investigations_pg`), so agents can join transactional state against analytical data in one SQL statement — the war room's memory of past verdicts. Optional: unset `PG_URL` and everything falls back to ClickHouse-only. |

## Running it

```bash
npm install
cp .env.example .env.local   # fill in values

# terminal 1 — Trigger.dev dev server (registers the tasks)
npx trigger.dev@latest dev

# terminal 2 — the app
npm run dev
```

Then open http://localhost:3000:

1. Hit **Ingest market data** (runs the `market-ingest` task; ~4 min) — or standalone: `npx tsx --env-file=.env.local scripts/seed.ts`
2. Ask **"What happened on Feb 24, 2022?"**
3. Watch the swarm argue its way to a verdict.

### OLTP layer (optional, for the OLAP + OLTP bonus)

Set `PG_URL` to a hosted Postgres (Neon free tier works) and run:

```bash
npx tsx --env-file=.env.local scripts/setup-pg.ts
```

This initialises the Postgres schema and creates `market.investigations_pg` — a ClickHouse table backed by the **PostgreSQL engine** that proxies every SELECT to Postgres at query time. No CDC pipeline, no sync jobs: OLTP state (sentinel config, investigation registry) is transactionally owned by Postgres, and OLAP queries join it live from ClickHouse.

### Live mode

**Scan live tape** pulls the freshest BTC/ETH 1-minute klines from Binance's free, keyless public endpoint (`data-api.binance.vision`), z-score scans the latest bar against the trailing 4 hours, and — if the math breaches threshold — **auto-dispatches the swarm** with a generated LIVE ALERT question. In deployed environments the `market-live-poll` cron does this every 5 minutes without a human in the loop. Every investigation reports its own **model cost** (token metering per agent, logged as `usage` events).

And the swarm keeps its integrity: when the sentinel fires on a marginal bar, the agents investigate and answer honestly — *"statistically unremarkable noise, not a genuine anomaly"* at 0.3 confidence — rather than inventing an incident.

## Architecture

```
question ──▶ /api/investigate ──▶ Trigger.dev: market-investigate (orchestrator)
                                        │  batch.triggerByTaskAndWait
                          ┌─────────┬───┴─────┬───────────┐
                        price     volume    xasset       news        (Claude on Bedrock)
                          │         │         │           │
                          └── SQL ──┴─ SQL ───┴── SQL ────┘
                                        ▼
                              ClickHouse (market.*)
                    bars / klines / news_events  +  agent_events (glass-box)
                                        ▲
                UI polls /api/runs/[id]/events ── agent graph,
                evidence cards, confidence market, verdict card
```

## Team

Built during the hackathon build window (17–23 July 2026). AI coding assistants were used, as explicitly permitted by the rules.
