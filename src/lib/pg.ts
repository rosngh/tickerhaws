import { Pool } from "pg";

/**
 * The OLTP layer (Postgres) — transactional app state, complementing the
 * OLAP layer (ClickHouse) that holds analytical market data + telemetry.
 *
 * What lives here and WHY it's OLTP-shaped:
 *  - sentinel_config: a single row read+UPDATEd in place (thresholds, cooldown)
 *  - investigations: one row per swarm run, INSERTed at dispatch and UPDATEd
 *    when the verdict lands — point lookups by primary key, row-level updates.
 *
 * ClickHouse queries this database live via its PostgreSQL table engine
 * (market.investigations_pg), so agents can JOIN transactional state against
 * analytical market data in a single SQL statement.
 *
 * Everything degrades gracefully when PG_URL is unset (falls back to
 * ClickHouse-only behaviour) so the project runs without the OLTP layer.
 */

let pool: Pool | null = null;
let schemaReady: Promise<void> | null = null;

export function pgEnabled(): boolean {
  return Boolean(process.env.PG_URL);
}

function pg(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.PG_URL,
      max: 3,
      // Hosted Postgres (Neon/Supabase) requires TLS.
      ssl: process.env.PG_URL?.includes("localhost") ? undefined : { rejectUnauthorized: false },
    });
  }
  return pool;
}

/** Create tables on first use; seed the singleton config row. */
async function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await pg().query(`
        CREATE TABLE IF NOT EXISTS sentinel_config (
          id               smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          vol_z            real NOT NULL DEFAULT 6,
          ret_z            real NOT NULL DEFAULT 6,
          cooldown_minutes int  NOT NULL DEFAULT 30,
          enabled          boolean NOT NULL DEFAULT true,
          updated_at       timestamptz NOT NULL DEFAULT now()
        )`);
      await pg().query(`
        CREATE TABLE IF NOT EXISTS investigations (
          run_id       text PRIMARY KEY,
          question     text NOT NULL,
          source       text NOT NULL DEFAULT 'manual',
          status       text NOT NULL DEFAULT 'running',
          verdict      text,
          confidence   real,
          cost_usd     real,
          started_at   timestamptz NOT NULL DEFAULT now(),
          completed_at timestamptz
        )`);
      await pg().query(
        `INSERT INTO sentinel_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING`,
      );
    })();
  }
  return schemaReady;
}

export type SentinelConfig = {
  volZ: number;
  retZ: number;
  cooldownMinutes: number;
  enabled: boolean;
};

export const DEFAULT_CONFIG: SentinelConfig = {
  volZ: 6,
  retZ: 6,
  cooldownMinutes: 30,
  enabled: true,
};

/** Read sentinel thresholds/cooldown (OLTP read; falls back to defaults). */
export async function getSentinelConfig(): Promise<SentinelConfig> {
  if (!pgEnabled()) return DEFAULT_CONFIG;
  await ensureSchema();
  const { rows } = await pg().query(
    `SELECT vol_z, ret_z, cooldown_minutes, enabled FROM sentinel_config WHERE id = 1`,
  );
  const r = rows[0];
  if (!r) return DEFAULT_CONFIG;
  return {
    volZ: Number(r.vol_z),
    retZ: Number(r.ret_z),
    cooldownMinutes: Number(r.cooldown_minutes),
    enabled: Boolean(r.enabled),
  };
}

/** Row-level UPDATE of the config (the textbook OLTP operation). */
export async function updateSentinelConfig(patch: Partial<SentinelConfig>): Promise<void> {
  if (!pgEnabled()) return;
  await ensureSchema();
  await pg().query(
    `UPDATE sentinel_config SET
       vol_z = COALESCE($1, vol_z),
       ret_z = COALESCE($2, ret_z),
       cooldown_minutes = COALESCE($3, cooldown_minutes),
       enabled = COALESCE($4, enabled),
       updated_at = now()
     WHERE id = 1`,
    [patch.volZ ?? null, patch.retZ ?? null, patch.cooldownMinutes ?? null, patch.enabled ?? null],
  );
}

/** Register a new investigation at dispatch time. */
export async function registerInvestigation(args: {
  runId: string;
  question: string;
  source: "manual" | "sentinel";
}): Promise<void> {
  if (!pgEnabled()) return;
  await ensureSchema();
  await pg().query(
    `INSERT INTO investigations (run_id, question, source)
     VALUES ($1, $2, $3) ON CONFLICT (run_id) DO NOTHING`,
    [args.runId, args.question, args.source],
  );
}

/** Close out an investigation when the critic delivers a verdict. */
export async function completeInvestigation(args: {
  runId: string;
  verdict: string;
  confidence: number;
  costUsd: number;
}): Promise<void> {
  if (!pgEnabled()) return;
  await ensureSchema();
  await pg().query(
    `UPDATE investigations SET
       status = 'done', verdict = $2, confidence = $3, cost_usd = $4, completed_at = now()
     WHERE run_id = $1`,
    [args.runId, args.verdict, args.confidence, args.costUsd],
  );
}

/** Was there a recent sentinel-triggered run? (cooldown check, PK-indexed) */
export async function sentinelInCooldown(cooldownMinutes: number): Promise<boolean> {
  if (!pgEnabled()) return false;
  await ensureSchema();
  const { rows } = await pg().query(
    `SELECT 1 FROM investigations
     WHERE source = 'sentinel' AND started_at > now() - ($1 || ' minutes')::interval
     LIMIT 1`,
    [String(cooldownMinutes)],
  );
  return rows.length > 0;
}

export type InvestigationRow = {
  runId: string;
  question: string;
  source: string;
  status: string;
  verdict: string | null;
  confidence: number | null;
  costUsd: number | null;
  startedAt: string;
};

/** Recent investigations for the UI (OLTP read path). */
export async function listInvestigations(limit = 8): Promise<InvestigationRow[]> {
  if (!pgEnabled()) return [];
  await ensureSchema();
  const { rows } = await pg().query(
    `SELECT run_id, question, source, status, verdict, confidence, cost_usd,
            to_char(started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') AS started_at
     FROM investigations ORDER BY started_at DESC LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({
    runId: r.run_id,
    question: r.question,
    source: r.source,
    status: r.status,
    verdict: r.verdict,
    confidence: r.confidence == null ? null : Number(r.confidence),
    costUsd: r.cost_usd == null ? null : Number(r.cost_usd),
    startedAt: r.started_at,
  }));
}
