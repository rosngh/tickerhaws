"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AgentGraph from "@/components/AgentGraph";
import TickerTape from "@/components/TickerTape";
import LiveTape from "@/components/LiveTape";
import EvidenceCard from "@/components/EvidenceCard";
import ConfidenceMarket from "@/components/ConfidenceMarket";
import VerdictCard from "@/components/VerdictCard";
import ActivityFeed from "@/components/ActivityFeed";
import type { SwarmEvent, EvidencePayload, VerdictPayload, UsagePayload } from "@/lib/types";

type RecentRun = {
  runId: string;
  started: string;
  events: number | null;
  done: boolean;
  auto: boolean;
  question: string;
  verdict?: string | null;
  costUsd?: number | null;
};

const SCENARIOS = [
  { label: "What happened on Feb 24, 2022?", q: "What happened to markets on Feb 24, 2022? Which instruments moved abnormally and why?" },
  { label: "Did the 2024 election move markets?", q: "Did the 2024 US election move markets? Look at price and volume anomalies around Nov 5-6, 2024, including minute-level crypto data." },
  { label: "Find the most anomalous day ever", q: "Find the single most anomalous trading day in the dataset — the day the most instruments moved by the largest z-scores — and attribute it to a real-world event." },
];

export default function Home() {
  const [question, setQuestion] = useState("");
  const [runId, setRunId] = useState<string | null>(null);
  const [events, setEvents] = useState<SwarmEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [replayPos, setReplayPos] = useState(-1); // -1 = live
  const [replaying, setReplaying] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentRun[]>([]);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const replayRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const noteRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopPolling = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  };
  const stopReplay = () => {
    if (replayRef.current) clearInterval(replayRef.current);
    replayRef.current = null;
    setReplaying(false);
  };

  const loadRecent = useCallback(async () => {
    try {
      const r = await fetch("/api/runs");
      const { runs } = await r.json();
      setRecent(runs ?? []);
    } catch {
      // non-critical
    }
  }, []);

  /** Follow a run live: reset the board and poll its events until verdict. */
  const watchRun = useCallback((id: string) => {
    setBusy(true);
    setEvents([]);
    setReplayPos(-1);
    stopReplay();
    stopPolling();
    setStartedAt(Date.now());
    setRunId(id);
    pollRef.current = setInterval(async () => {
      const r = await fetch(`/api/runs/${id}/events`);
      const { events: evs } = await r.json();
      setEvents(evs);
      if (evs.some((e: SwarmEvent) => e.event_type === "verdict")) {
        stopPolling();
        setBusy(false);
      }
    }, 1500);
  }, []);

  const startInvestigation = useCallback(async (q: string) => {
    if (q.trim().length < 3) return;
    const res = await fetch("/api/investigate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: q }),
    });
    const { runId: id } = await res.json();
    watchRun(id);
  }, [watchRun]);

  const flashNote = (msg: string) => {
    if (noteRef.current) clearTimeout(noteRef.current);
    setScanNote(msg);
    noteRef.current = setTimeout(() => setScanNote(null), 12000);
  };

  /** Poll fresh Binance klines + sentinel scan; auto-follow any triggered run. */
  const scanLive = useCallback(async () => {
    setScanning(true);
    if (noteRef.current) clearTimeout(noteRef.current);
    setScanNote("◉ Polling Binance for fresh 1m klines, then z-score scanning the tape — takes ~30–60s…");
    try {
      const res = await fetch("/api/live", { method: "POST" });
      const out = await res.json();
      if (out.triggeredRunId) {
        flashNote("🚨 Sentinel breach — swarm auto-dispatched");
        watchRun(out.triggeredRunId);
      } else if (out.cooldownActive) {
        flashNote("Anomaly seen, but sentinel is in cooldown — no new run");
      } else if (out.disabled) {
        flashNote("Sentinel is disabled in config (Postgres sentinel_config.enabled = false)");
      } else if (out.scans?.length) {
        const s = out.scans
          .map((x: { symbol: string; volZ: number | null; retZ: number | null }) =>
            `${x.symbol.replace("USDT", "")} vol z ${x.volZ ?? "—"} · ret z ${x.retZ ?? "—"}`)
          .join("  |  ");
        flashNote(`Tape quiet, no breach — ${s}`);
      } else {
        flashNote(out.error ? `Scan failed: ${out.error}` : "Scan returned no data");
      }
    } catch {
      flashNote("Scan failed — is the Trigger.dev dev server running?");
    } finally {
      setScanning(false);
      loadRecent();
    }
  }, [watchRun, loadRecent]);

  useEffect(() => {
    if (!busy || !startedAt) return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy, startedAt]);

  useEffect(() => () => { stopPolling(); stopReplay(); }, []);

  // Deep-link: /?run=<runId> reloads a past investigation from ClickHouse.
  useEffect(() => {
    loadRecent();
    const id = new URLSearchParams(window.location.search).get("run");
    if (!id) return;
    setRunId(id);
    (async () => {
      const r = await fetch(`/api/runs/${id}/events`);
      const { events: evs } = await r.json();
      setEvents(evs);
    })();
  }, [loadRecent]);

  /** Load a past run read-only (no live polling if it already has a verdict). */
  const openRun = useCallback(async (id: string) => {
    stopReplay();
    stopPolling();
    setReplayPos(-1);
    setRunId(id);
    const r = await fetch(`/api/runs/${id}/events`);
    const { events: evs } = await r.json();
    setEvents(evs);
    if (!evs.some((e: SwarmEvent) => e.event_type === "verdict")) watchRun(id);
    else setBusy(false);
  }, [watchRun]);

  const seed = async () => {
    setSeeding(true);
    await fetch("/api/seed", { method: "POST" });
    setTimeout(() => setSeeding(false), 5000);
  };

  const startReplay = () => {
    stopReplay();
    setReplaying(true);
    setReplayPos(0);
    replayRef.current = setInterval(() => {
      setReplayPos((p) => {
        if (p >= events.length) {
          stopReplay();
          return -1;
        }
        return p + 1;
      });
    }, 350);
  };

  const visible = replayPos === -1 ? events : events.slice(0, replayPos);
  const evidence = visible
    .filter((e) => e.event_type === "evidence")
    .map((e) => e.payload as EvidencePayload);
  const verdict = visible.find((e) => e.event_type === "verdict")?.payload as
    | VerdictPayload
    | undefined;
  const done = events.some((e) => e.event_type === "verdict");
  const sqlCount = visible.filter((e) => e.event_type === "sql").length;
  const agentCount = new Set(
    visible.filter((e) => e.event_type === "spawned").map((e) => e.agent)
  ).size;
  const consensus = (() => {
    const latest = new Map<string, number>();
    for (const e of visible)
      if (e.event_type === "confidence" || e.event_type === "verdict")
        latest.set(e.agent, e.confidence);
    const vals = Array.from(latest.values());
    return vals.length ? Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 100) : null;
  })();
  const spend = (() => {
    let costUsd = 0;
    let tokens = 0;
    for (const e of visible) {
      if (e.event_type !== "usage") continue;
      const u = e.payload as UsagePayload;
      costUsd += u.costUsd ?? 0;
      tokens += (u.inputTokens ?? 0) + (u.outputTokens ?? 0);
    }
    return { costUsd, tokens };
  })();
  const fmtUsd = (v: number) => (v >= 0.1 ? `$${v.toFixed(2)}` : `$${v.toFixed(4)}`);

  return (
    <div className="flex min-h-screen flex-col">
      {/* ── Top bar ─────────────────────────────────────────────────────── */}
      <header
        className="sticky top-0 z-50 flex h-14 items-center gap-4 border-b px-4 lg:px-6"
        style={{ borderColor: "var(--border)", background: "rgba(10,11,14,0.85)", backdropFilter: "blur(12px)" }}
      >
        <a href="/" className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={34} height={34} />
          <span className="text-[19px] font-bold tracking-tight">
            Ticker<span className="text-trg">HAWS</span>
          </span>
        </a>

        <div className="mx-auto">
          {busy ? (
            <span className="chip" style={{ borderColor: "rgba(245,197,24,0.4)", color: "var(--ch-gold)" }}>
              <span className="pulse-dot" style={{ background: "var(--ch-gold)" }} />
              INVESTIGATING · {elapsed}s
            </span>
          ) : done ? (
            <span className="chip" style={{ borderColor: "rgba(40,245,164,0.4)", color: "var(--tr-green)" }}>
              <span className="pulse-dot" style={{ background: "var(--tr-green)" }} />
              VERDICT REACHED
            </span>
          ) : (
            <span className="chip">
              <span className="pulse-dot" style={{ background: "var(--text-faint)" }} />
              STANDING BY
            </span>
          )}
        </div>

        <nav className="flex items-center gap-1">
          <a className="btn btn-ghost hidden md:inline-flex" href="https://cloud.trigger.dev" target="_blank" rel="noreferrer">
            Trigger.dev runs ↗
          </a>
          <a className="btn btn-ghost hidden md:inline-flex" href="https://console.clickhouse.cloud" target="_blank" rel="noreferrer">
            ClickHouse console ↗
          </a>
          <button className="btn" onClick={seed} disabled={busy || seeding}>
            {seeding ? "Ingesting…" : "Ingest market data"}
          </button>
        </nav>
      </header>

      {/* ── Price tape ───────────────────────────────────────────────────── */}
      <TickerTape />

      {/* ── Main ─────────────────────────────────────────────────────────── */}
      <main className="mx-auto w-full max-w-[1800px] flex-1 space-y-4 px-4 py-4 lg:px-6">
        {/* Command bar */}
        <section className="space-y-2.5">
          <div className="prompt-glow">
            <div className="flex items-center gap-2 rounded-[13px] px-4" style={{ background: "#0e1016" }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className="shrink-0 opacity-60">
                <path d="M12 3l1.9 5.4L19 10l-5.1 1.6L12 17l-1.9-5.4L5 10l5.1-1.6L12 3z" stroke="url(#g1)" strokeWidth="1.5" strokeLinejoin="round"/>
                <defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#FCFF74"/><stop offset="1" stopColor="#28F5A4"/></linearGradient></defs>
              </svg>
              <input
                className="h-12 w-full bg-transparent text-[15px] outline-none placeholder:text-faint"
                value={question}
                placeholder="Ask about any market move since 2019 — invasion day, election night, tariff shocks…"
                disabled={busy}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && !busy && startInvestigation(question)}
              />
              <button
                aria-label="Investigate"
                disabled={busy || question.trim().length < 3}
                onClick={() => startInvestigation(question)}
                className="my-2 shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-black transition-opacity disabled:opacity-40"
                style={{ background: "linear-gradient(120deg, var(--ch-yellow), var(--tr-green))" }}
              >
                Investigate
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="micro-label">Scenarios</span>
            {SCENARIOS.map((s) => (
              <button
                key={s.label}
                className="btn"
                disabled={busy}
                onClick={() => { setQuestion(s.q); startInvestigation(s.q); }}
              >
                {s.label}
              </button>
            ))}
            <button
              className="btn"
              style={{ borderColor: "rgba(40,245,164,0.4)", color: "var(--tr-green)" }}
              disabled={busy || scanning}
              onClick={scanLive}
              title="Pull fresh Binance 1m klines into ClickHouse and z-score scan the tape; a breach auto-dispatches the swarm"
            >
              {scanning ? "⚡ Sentinel scanning…" : "⚡ Sentinel scan"}
            </button>
            {runId && done && (
              <button className="btn ml-auto" onClick={replaying ? stopReplay : startReplay}>
                {replaying ? "⏸ Pause replay" : "▶ Replay investigation"}
              </button>
            )}
          </div>

          {scanNote && (
            <div className="chip fade-up font-mono text-[11px]" style={{ color: "var(--text-dim)" }}>
              {scanNote}
            </div>
          )}

          {recent.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="micro-label">Recent investigations</span>
              {recent.map((r) => (
                <button
                  key={r.runId}
                  className="chip transition-colors hover:border-[#454c5e]"
                  style={runId === r.runId ? { borderColor: "rgba(40,245,164,0.4)", color: "var(--tr-green)" } : undefined}
                  title={r.question || r.runId}
                  onClick={() => openRun(r.runId)}
                >
                  {r.auto && <span style={{ color: "var(--ch-gold)" }}>⚡</span>}
                  <span className="max-w-[180px] truncate">
                    {r.question ? r.question.slice(0, 40) : r.runId.slice(0, 12)}
                  </span>
                  <span className="font-mono text-[9px] opacity-60">{r.done ? "✓" : "…"}</span>
                </button>
              ))}
            </div>
          )}

          {runId && done && (
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={events.length}
                value={replayPos === -1 ? events.length : replayPos}
                onChange={(e) => {
                  stopReplay();
                  const v = Number(e.target.value);
                  setReplayPos(v >= events.length ? -1 : v);
                }}
                className="h-1 flex-1 cursor-pointer appearance-none rounded-full accent-[#28F5A4]"
                style={{ background: "var(--border-strong)" }}
              />
              <span
                className="chip font-mono tabular-nums"
                style={replayPos === -1 ? { borderColor: "rgba(40,245,164,0.4)", color: "var(--tr-green)" } : undefined}
              >
                {replayPos === -1 ? "LIVE" : `${replayPos}/${events.length}`}
              </span>
            </div>
          )}
        </section>

        {/* Live streaming market panel — always on, like a real trading floor */}
        <LiveTape />

        {runId ? (
          <>
            {/* KPI strip */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Kpi label="Agents active" value={agentCount} sub={busy ? "fanning out" : done ? "all reported" : "—"} accent="#5b8def" />
              <Kpi label="SQL queries run" value={sqlCount} sub="written by agents" accent="#f5c518" />
              <Kpi label="Evidence collected" value={evidence.length} sub="charts submitted" accent="#a78bfa" />
              <Kpi
                label="Model spend"
                value={spend.tokens > 0 ? fmtUsd(spend.costUsd) : "—"}
                sub={spend.tokens > 0 ? `${Intl.NumberFormat("en", { notation: "compact" }).format(spend.tokens)} tokens on Bedrock` : busy ? "metering…" : "—"}
                accent="#fb923c"
              />
              <Kpi
                label="Consensus"
                value={consensus !== null ? `${consensus}%` : "—"}
                sub={verdict ? "verdict reached" : busy ? "investigating" : "idle"}
                accent="var(--tr-green)"
                glow={!!verdict}
              />
            </section>

            {/* Swarm + confidence */}
            <section className="grid grid-cols-1 gap-3 xl:grid-cols-5">
              <div className="panel fade-up xl:col-span-3">
                <div className="panel-header">
                  <span className="micro-label">The swarm</span>
                  <span className="text-[11px] text-faint">Trigger.dev orchestration · Amazon Bedrock reasoning</span>
                  <span className="ml-auto flex items-center gap-1.5">
                    {busy && <span className="chip" style={{ color: "var(--ch-gold)" }}>running</span>}
                    {done && <span className="chip" style={{ color: "var(--tr-green)" }}>complete</span>}
                  </span>
                </div>
                <div className="p-3">
                  <AgentGraph events={visible} />
                </div>
              </div>
              <div className="xl:col-span-2">
                <ConfidenceMarket events={visible} />
              </div>
            </section>

            {/* Verdict */}
            {verdict && (
              <VerdictCard
                verdict={verdict}
                stats={{
                  agents: agentCount,
                  sql: sqlCount,
                  evidence: evidence.length,
                  costUsd: spend.tokens > 0 ? spend.costUsd : undefined,
                }}
              />
            )}

            {/* Evidence + activity */}
            <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
              <div className="panel fade-up xl:col-span-2">
                <div className="panel-header">
                  <span className="micro-label">Evidence gallery</span>
                  <span className="chip font-mono">{evidence.length}</span>
                  <span className="ml-auto text-[11px] text-faint">charts rendered from SQL the agents wrote</span>
                </div>
                <div className="p-3">
                  {evidence.length === 0 ? (
                    busy ? (
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        {[0, 1].map((i) => (
                          <div key={i} className="shimmer h-48 rounded-lg" />
                        ))}
                      </div>
                    ) : (
                      <div className="py-12 text-center text-sm text-faint">
                        Evidence lands here as agents submit it.
                      </div>
                    )
                  ) : (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {evidence.map((ev, i) => (
                        <EvidenceCard key={`${ev.agent}-${i}`} evidence={ev} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <ActivityFeed events={visible} busy={busy} />
            </section>
          </>
        ) : (
          /* Empty state */
          <section className="panel flex flex-col items-center justify-center py-16 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/radar.svg" alt="" width={220} height={220} className="mb-6" />
            <h2 className="text-xl font-semibold tracking-tight">The trading floor is quiet</h2>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-dim">
              Pick a scenario above, or ask your own question. The swarm fans out four quant
              agents — price, volume, cross-asset, news — over real market data (2019 → today)
              and argues its way to a verdict — every step logged to ClickHouse and replayable.
            </p>
          </section>
        )}
      </main>

      {/* ── Footer ───────────────────────────────────────────────────────── */}
      <footer className="border-t py-3 text-center text-xs text-faint" style={{ borderColor: "var(--border)" }}>
        Agents orchestrated by <a className="text-trg hover:underline" href="https://trigger.dev" target="_blank" rel="noreferrer">Trigger.dev</a>
        {" · "}thinking on <span style={{ color: "var(--ch-gold)" }}>Amazon Bedrock (Claude)</span>
        {" · "}investigating + remembering in <a className="hover:underline" style={{ color: "var(--ch-yellow)" }} href="https://clickhouse.cloud" target="_blank" rel="noreferrer">ClickHouse Cloud</a>
        {" — "}real market data from Yahoo Finance + Binance, every agent action queryable in <code className="font-mono text-dim">market.agent_events</code>
      </footer>
    </div>
  );
}

/* KPI stat card */
function Kpi({
  label, value, sub, accent, glow,
}: {
  label: string; value: number | string; sub: string; accent: string; glow?: boolean;
}) {
  return (
    <div
      className="panel fade-up px-5 py-4"
      style={glow ? { borderColor: "rgba(40,245,164,0.45)", boxShadow: "0 0 18px rgba(40,245,164,0.12)" } : undefined}
    >
      <div className="micro-label">{label}</div>
      <div className="mt-1 font-mono text-3xl font-semibold tabular-nums tracking-tight" style={{ color: accent }}>
        {value}
      </div>
      <div className="mt-0.5 text-[11px] text-faint">{sub}</div>
    </div>
  );
}
