"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { NMTabsContent, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";
import { TrailTabs } from "@/components/features/nav/TrailTabs";
import { nodesForTurn } from "@/features/reception/flow/nodesForTurn";
import { FLOW_NODES } from "@/features/reception/flow/receptionFlow";

import { ReceptionFlowLoader } from "./ReceptionFlowLoader";
import { ReceptionAppointments } from "./ReceptionAppointments";
import { ReceptionLab, SpeakButton, touchedAppointments, type LabTurnView } from "./ReceptionLab";
import { ReceptionPrompt } from "./ReceptionPrompt";
import { ReceptionConfigEditor } from "./ReceptionConfigEditor";

// The tabs of Configurare recepție. Each tab lands with its feature — no
// empty tabs ahead of time (same rule as the platform nav).
const TABS = { test: "Test", programari: "Programări", schema: "Schemă", prompt: "Prompt", config: "Configurare" } as const;

const LABEL = new Map(FLOW_NODES.map((n) => [n.id, n.label.split("\n")[0]]));

type Placed = { turnIndex: number; nodes: string[] };

/** Every agent line of the lab call, placed on the conversation map. */
function placeTurns(turns: LabTurnView[]): Placed[] {
  const placed: Placed[] = [];
  let previous: string | null = null;
  turns.forEach((t, i) => {
    if (t.role !== "agent") return;
    const nodes =
      i === 0
        ? ["salut", "router"]
        : nodesForTurn({ events: t.events ?? [], reply: t.text, urgent: !!t.urgent, previous });
    previous = nodes[nodes.length - 1] ?? previous;
    placed.push({ turnIndex: i, nodes });
  });
  return placed;
}

export function ReceptionWorkbench() {
  const [turns, setTurns] = React.useState<LabTurnView[]>([]);
  const [selected, setSelected] = React.useState<number | null>(null);
  const [focusNode, setFocusNode] = React.useState<string | null>(null);

  const placed = React.useMemo(() => placeTurns(turns), [turns]);
  const path = React.useMemo(() => placed.flatMap((p) => p.nodes), [placed]);
  const counts = React.useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of placed) for (const id of new Set(p.nodes)) c[id] = (c[id] ?? 0) + 1;
    return c;
  }, [placed]);

  // Follow the newest line unless the user is stepping through history.
  const current = placed.find((p) => p.turnIndex === selected) ?? placed[placed.length - 1];
  const position = current ? placed.indexOf(current) : -1;
  const step = (delta: number) => {
    const next = placed[position + delta];
    if (next) setSelected(next.turnIndex);
  };

  const touched = React.useMemo(() => touchedAppointments(turns), [turns]);
  const atNode = focusNode ? placed.filter((p) => p.nodes.includes(focusNode)) : [];

  return (
    <TrailTabs defaultValue="test" labels={TABS} className="flex min-h-0 flex-1 flex-col">
      <NMTabsList>
        {Object.entries(TABS).map(([value, label]) => (
          <NMTabsTrigger key={value} value={value}>
            {label}
          </NMTabsTrigger>
        ))}
      </NMTabsList>

      <NMTabsContent value="test" className="grid min-h-0 flex-1 gap-4 pt-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <ReceptionLab onTurns={setTurns} selected={current?.turnIndex ?? null} onSelect={setSelected} />

        <div className="flex min-h-0 flex-col border border-border-muted">
          <div className="flex items-center justify-between gap-3 border-b border-border-muted px-4 py-2">
            <p className="min-w-0 truncate font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
              {current
                ? `Pasul ${position + 1} din ${placed.length} · ${current.nodes.map((id) => LABEL.get(id)).join(" → ")}`
                : "Drumul conversației apare aici"}
            </p>
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                aria-label="Pasul anterior"
                disabled={position <= 0}
                onClick={() => step(-1)}
                className="border border-border-muted p-1 disabled:opacity-40"
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                type="button"
                aria-label="Pasul următor"
                disabled={position < 0 || position >= placed.length - 1}
                onClick={() => step(1)}
                className="border border-border-muted p-1 disabled:opacity-40"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
          <div className="relative min-h-[420px] flex-1">
            <ReceptionFlowLoader
              path={path}
              current={current?.nodes ?? []}
              counts={counts}
              onNodeClick={(id) => setFocusNode(id === focusNode ? null : id)}
            />
          </div>
          {focusNode && (
            <div className="max-h-56 overflow-y-auto border-t border-border-muted p-3">
              <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
                Spus la „{LABEL.get(focusNode)}” în acest apel
              </p>
              {atNode.length === 0 ? (
                <p className="font-mono text-xs text-faint">Nimic încă.</p>
              ) : (
                <ul className="space-y-2">
                  {atNode.map((p) => {
                    const t = turns[p.turnIndex];
                    if (t.role !== "agent") return null;
                    return (
                      <li key={p.turnIndex} className="flex items-start gap-2 text-sm">
                        <button
                          type="button"
                          className="text-left hover:underline"
                          onClick={() => setSelected(p.turnIndex)}
                        >
                          {t.spoken ?? "(tăcere)"}
                        </button>
                        {t.spoken && (
                          <span className="font-mono text-[11px]">
                            <SpeakButton text={t.spoken} />
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </NMTabsContent>

      <NMTabsContent value="programari" className="flex min-h-0 flex-1 flex-col pt-4">
        <ReceptionAppointments touched={touched} />
      </NMTabsContent>

      <NMTabsContent value="schema" className="flex min-h-0 flex-1 flex-col pt-4">
        <p className="mb-3 max-w-3xl font-mono text-xs leading-relaxed text-muted-foreground">
          Toată conversația posibilă: routerul trimite apelul pe o cale, fiecare cale se întoarce la „Vă mai pot ajuta cu
          ceva?”. Nodurile galbene sunt impuse în cod, cele albastre sunt tool-uri, cele punctate sunt decizii.
        </p>
        <div className="relative min-h-[600px] flex-1 border border-border-muted">
          <ReceptionFlowLoader />
        </div>
      </NMTabsContent>

      <NMTabsContent value="prompt" className="flex min-h-0 flex-1 flex-col pt-4">
        <ReceptionPrompt />
      </NMTabsContent>

      <NMTabsContent value="config" className="flex min-h-0 flex-1 flex-col pt-4">
        <ReceptionConfigEditor />
      </NMTabsContent>
    </TrailTabs>
  );
}
