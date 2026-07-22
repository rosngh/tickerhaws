"use client";

import type { VerdictPayload } from "@/lib/types";
import { agentColor } from "@/lib/ui";

export type VerdictStats = {
  agents: number;
  sql: number;
  evidence: number;
  costUsd?: number;
};

/** The final synthesized answer — glowing banner card per the Venue design. */
export default function VerdictCard({
  verdict,
  stats,
}: {
  verdict: VerdictPayload;
  stats?: VerdictStats;
}) {
  const pct = Math.round((verdict.confidence ?? 0) * 100);
  const gaugeColor = pct >= 80 ? "var(--tr-green)" : pct >= 50 ? "var(--ch-gold)" : "var(--red)";

  return (
    <section
      className="fade-up rounded-xl border p-5"
      style={{
        background: "linear-gradient(180deg, rgba(40,245,164,0.05), rgba(18,20,26,0.9))",
        borderColor: "rgba(40,245,164,0.45)",
        boxShadow: "0 0 32px rgba(40,245,164,0.10)",
      }}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        {/* headline + summary */}
        <div className="min-w-0 flex-1">
          <div className="micro-label" style={{ color: "var(--tr-green)" }}>
            Investigation verdict
          </div>
          <h2 className="mt-1.5 text-lg font-semibold leading-snug tracking-tight lg:text-xl">
            {verdict.verdict}
          </h2>
          <p className="mt-2 text-[13px] leading-relaxed text-dim">
            Synthesized by the critic agent from all specialist findings.
          </p>
          {verdict.action && (
            <div
              className="mt-3 rounded-lg border px-3 py-2 text-[13px] leading-relaxed"
              style={{ borderColor: "rgba(245,197,24,0.35)", background: "rgba(245,197,24,0.06)" }}
            >
              <span className="micro-label" style={{ color: "var(--ch-gold)" }}>Recommended action</span>
              <div className="mt-0.5 text-ink">{verdict.action}</div>
            </div>
          )}
        </div>

        {/* confidence gauge + stats */}
        <div className="w-full shrink-0 lg:w-64">
          <div className="micro-label">Overall confidence</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-semibold tabular-nums" style={{ color: gaugeColor }}>
              {pct}%
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--border)" }}>
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{ width: `${pct}%`, background: `linear-gradient(90deg, var(--ch-yellow), ${gaugeColor})` }}
            />
          </div>
          {stats && (
            <div className={`mt-3 grid gap-2 text-center ${stats.costUsd != null ? "grid-cols-4" : "grid-cols-3"}`}>
              <MiniStat label="agents" value={stats.agents} />
              <MiniStat label="queries" value={stats.sql} />
              <MiniStat label="evidence" value={stats.evidence} />
              {stats.costUsd != null && (
                <MiniStat
                  label="cost"
                  value={stats.costUsd >= 0.1 ? `$${stats.costUsd.toFixed(2)}` : `$${stats.costUsd.toFixed(4)}`}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* timeline chips */}
      {verdict.timeline && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: "rgba(40,245,164,0.15)" }}>
          <span className="micro-label">Timeline</span>
          {verdict.timeline
            .split(/[;→]/)
            .map((s) => s.trim())
            .filter(Boolean)
            .map((step, i) => (
              <span key={i} className="chip font-mono text-[10px]">
                {step}
              </span>
            ))}
        </div>
      )}

      {/* critic notes */}
      {verdict.critiques && verdict.critiques.length > 0 && (
        <div className="mt-3 space-y-1 border-t pt-3" style={{ borderColor: "rgba(40,245,164,0.15)" }}>
          <span className="micro-label">Critic notes per agent</span>
          {verdict.critiques.map((c, i) => (
            <div key={i} className="flex items-baseline gap-2 text-[12px] leading-relaxed text-dim">
              <span className="shrink-0 font-semibold" style={{ color: agentColor(c.agent) }}>
                {c.agent}
              </span>
              {c.note}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function MiniStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg border px-2 py-1.5" style={{ borderColor: "var(--border)", background: "var(--panel)" }}>
      <div className="font-mono text-base font-semibold tabular-nums">{value}</div>
      <div className="text-[9px] uppercase tracking-wider text-faint">{label}</div>
    </div>
  );
}
