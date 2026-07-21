"use client";

import { useMemo } from "react";
import ReactFlow, { type Node, type Edge } from "reactflow";
import "reactflow/dist/style.css";
import type { SwarmEvent } from "@/lib/types";
import { agentColor, agentBg } from "@/lib/ui";

const AGENTS = ["price", "volume", "xasset", "news"];

function statusOf(agent: string, events: SwarmEvent[]) {
  const mine = events.filter((e) => e.agent === agent);
  if (mine.some((e) => e.event_type === "confidence")) return "done";
  if (mine.length > 0) return "working";
  return "idle";
}

function nodeStyle(agent: string, status: "idle" | "working" | "done"): React.CSSProperties {
  const c = agentColor(agent);
  if (status === "idle")
    return {
      background: "var(--panel-2)",
      color: "var(--text-faint)",
      border: "1px solid var(--border-strong)",
      borderRadius: 8,
      fontSize: 11,
      fontWeight: 600,
      letterSpacing: "0.08em",
      padding: "8px 14px",
    };
  return {
    background: agentBg(agent),
    color: c,
    border: `1px solid ${c}`,
    borderRadius: 8,
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: "0.08em",
    padding: "8px 14px",
    boxShadow: status === "working" ? `0 0 14px ${c}44` : "none",
  };
}

/** Live view of the swarm: orchestrator → specialists → critic. */
export default function AgentGraph({ events }: { events: SwarmEvent[] }) {
  const { nodes, edges } = useMemo(() => {
    const hasVerdict = events.some((e) => e.event_type === "verdict");
    const nodes: Node[] = [
      {
        id: "orchestrator",
        position: { x: 260, y: 0 },
        data: { label: "ORCHESTRATOR" },
        style: nodeStyle("orchestrator", events.length > 0 ? "done" : "idle"),
      },
      ...AGENTS.map((a, i) => {
        const status = statusOf(a, events);
        const sqlCount = events.filter(
          (e) => e.agent === a && e.event_type === "sql",
        ).length;
        return {
          id: a,
          position: { x: 6 + i * 172, y: 128 },
          data: {
            label: `${a.toUpperCase()}${sqlCount ? ` · ${sqlCount}q` : ""}${
              status === "working" ? " …" : status === "done" ? " ✓" : ""
            }`,
          },
          style: nodeStyle(a, status),
        } satisfies Node;
      }),
      {
        id: "critic",
        position: { x: 268, y: 256 },
        data: { label: `CRITIC${hasVerdict ? " ✓" : ""}` },
        style: nodeStyle("critic", hasVerdict ? "done" : "idle"),
      },
    ];
    const edges: Edge[] = [
      ...AGENTS.map((a) => {
        const working = statusOf(a, events) === "working";
        return {
          id: `o-${a}`,
          source: "orchestrator",
          target: a,
          animated: working,
          style: { stroke: working ? agentColor(a) : "var(--border-strong)", strokeWidth: 1.5 },
        };
      }),
      ...AGENTS.map((a) => {
        const active = statusOf(a, events) === "done" && !hasVerdict;
        return {
          id: `${a}-c`,
          source: a,
          target: "critic",
          animated: active,
          style: { stroke: active ? agentColor(a) : "var(--border-strong)", strokeWidth: 1.5 },
        };
      }),
    ];
    return { nodes, edges };
  }, [events]);

  return (
    <div className="relative">
      <div className="dot-grid h-[380px] overflow-hidden rounded-lg border" style={{ background: "var(--bg)", borderColor: "var(--border)" }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          fitViewOptions={{ padding: 0.18 }}
          proOptions={{ hideAttribution: true }}
          nodesDraggable={false}
          nodesConnectable={false}
          zoomOnScroll={false}
          panOnDrag={false}
        />
      </div>
      {/* legend */}
      <div className="mt-2 flex flex-wrap items-center gap-3 px-1">
        <span className="micro-label">Agent types</span>
        {AGENTS.map((a) => (
          <span key={a} className="flex items-center gap-1.5 text-[11px] text-dim">
            <span className="h-2 w-2 rounded-full" style={{ background: agentColor(a) }} />
            {a}
          </span>
        ))}
        <span className="flex items-center gap-1.5 text-[11px] text-dim">
          <span className="h-2 w-2 rounded-full" style={{ background: agentColor("critic") }} />
          critic
        </span>
      </div>
    </div>
  );
}
