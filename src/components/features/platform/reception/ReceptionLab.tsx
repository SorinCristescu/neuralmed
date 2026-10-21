"use client";

import * as React from "react";
import { Loader2, Volume2 } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { NMInput } from "@/components/nm/input";
import {
  labEnd,
  labSay,
  labSpeak,
  labStart,
} from "@/features/reception-lab/server/labActions";
import type { LabCall } from "@/features/reception-lab/lab";
import type { ReceptionTraceEvent } from "@/features/reception/server/trace";
import { notify } from "@/lib/toast";

// Platform → Configurare recepție → Test. A text conversation with the phone
// receptionist on the real voice code path, in Cabinet Test Recepție. Every
// agent line shows what the caller would HEAR (speakable text, plus the
// relay's filler before it), how long it took, and — expandable — the model
// calls, tools and guardrails behind it.

export type LabTurnView =
  | { role: "patient"; text: string }
  | {
      role: "agent";
      text: string | null;
      spoken: string | null;
      filler?: string | null;
      ms?: number;
      urgent?: boolean;
      events?: ReceptionTraceEvent[];
    };

export function ReceptionLab({
  onTurns,
  selected,
  onSelect,
}: {
  /** Lets a sibling (the conversation map) follow the session. */
  onTurns?: (turns: LabTurnView[]) => void;
  selected?: number | null;
  onSelect?: (index: number) => void;
}) {
  const [call, setCall] = React.useState<LabCall | null>(null);
  const [turns, setTurns] = React.useState<LabTurnView[]>([]);
  const [seq, setSeq] = React.useState(0);
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  // Which configuration the call runs: what is live, or the draft being edited.
  const [source, setSource] = React.useState<"active" | "draft">("active");
  const [callSource, setCallSource] = React.useState<"active" | "draft">("active");
  const endRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    onTurns?.(turns);
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns, onTurns]);

  async function start() {
    setBusy(true);
    try {
      if (call) await labEnd({ call });
      const res = await labStart({ source });
      if (!res.ok) {
        notify.error(res.message);
        return;
      }
      setCall(res.call);
      setCallSource(source);
      setSeq(0);
      setTurns([{ role: "agent", text: res.opening, spoken: res.spoken }]);
    } finally {
      setBusy(false);
    }
  }

  async function end() {
    if (!call) return;
    setBusy(true);
    try {
      await labEnd({ call });
      setCall(null);
    } finally {
      setBusy(false);
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const said = text.trim();
    if (!call || !said || busy) return;
    const lastAgent = [...turns].reverse().find((t) => t.role === "agent");
    const nextSeq = seq + 1;
    setSeq(nextSeq);
    setText("");
    setTurns((t) => [...t, { role: "patient", text: said }]);
    setBusy(true);
    try {
      const res = await labSay({
        call,
        seq: nextSeq,
        text: said,
        lastReply: lastAgent && lastAgent.role === "agent" ? lastAgent.text : null,
        source: callSource,
      });
      if (!res.ok) {
        notify.error(res.message);
        return;
      }
      setTurns((t) => [
        ...t,
        {
          role: "agent",
          text: res.reply,
          spoken: res.spoken,
          filler: res.filler,
          ms: res.ms,
          urgent: res.urgent,
          events: res.events,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col border border-border-muted bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border-muted px-4 py-3">
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
          {call
            ? `Apel de test · ${call.phone} · ${callSource === "draft" ? "ciornă" : "versiunea activă"}`
            : "Cabinet Test Recepție"}
        </p>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
            Rulează
            <select
              aria-label="Configurația folosită"
              value={source}
              onChange={(e) => setSource(e.target.value as "active" | "draft")}
              className="border border-border-muted bg-background px-1 py-1 text-xs"
            >
              <option value="active">versiunea activă</option>
              <option value="draft">ciorna</option>
            </select>
          </label>
          {call && (
            <NMButton size="sm" variant="ghost" onClick={end} disabled={busy}>
              Încheie apelul
            </NMButton>
          )}
          <NMButton size="sm" onClick={start} disabled={busy}>
            {call ? "Apel nou" : "Pornește un apel de test"}
          </NMButton>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" data-doc="lab-conversatie">
        {turns.length === 0 && (
          <p className="font-mono text-xs leading-relaxed text-faint">
            Porniți un apel de test. Scrieți ca pacientul; recepționerul răspunde pe aceeași cale de cod ca la telefon
            (prompt vocal, tool-uri, guardrails), în Cabinet Test Recepție. Programările ajung doar în calendarul acestui
            cabinet și nu pleacă niciun WhatsApp.
          </p>
        )}
        {turns.map((t, i) =>
          t.role === "patient" ? (
            <div key={i} className="ml-auto max-w-[80%] border border-border-muted bg-surface-card px-3 py-2 text-sm">
              {t.text}
            </div>
          ) : (
            <AgentTurn key={i} turn={t} active={selected === i} onSelect={() => onSelect?.(i)} />
          ),
        )}
        {busy && call && (
          <p className="flex items-center gap-2 font-mono text-xs text-faint">
            <Loader2 className="size-3 animate-spin" /> recepționerul răspunde…
          </p>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={send} className="flex gap-2 border-t border-border-muted p-3">
        <NMInput
          aria-label="Ce spune pacientul"
          placeholder={call ? "Ce spune pacientul…" : "Porniți întâi un apel de test"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={!call}
        />
        <NMButton type="submit" size="sm" disabled={!call || busy || !text.trim()}>
          Trimite
        </NMButton>
      </form>
    </div>
  );
}

function AgentTurn({
  turn,
  active,
  onSelect,
}: {
  turn: Extract<LabTurnView, { role: "agent" }>;
  active: boolean;
  onSelect: () => void;
}) {
  const tools = (turn.events ?? []).filter((e) => e.type === "tool");
  const guards = (turn.events ?? []).filter((e) => e.type === "guard");
  const llm = (turn.events ?? []).filter((e) => e.type === "llm");
  return (
    <div
      className={`max-w-[90%] border px-3 py-2 ${active ? "border-primary" : "border-border-muted"} ${
        turn.urgent ? "bg-danger-soft" : "bg-background"
      }`}
      onClick={onSelect}
    >
      {turn.filler && (
        <p className="mb-1 font-mono text-[11px] text-faint">
          relay, înainte: „{turn.filler}”
        </p>
      )}
      {turn.spoken ? (
        <p className="text-sm">{turn.spoken}</p>
      ) : (
        <p className="font-mono text-xs text-faint">(tăcere: recepționerul nu răspunde)</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground">
        {turn.spoken && <SpeakButton text={turn.spoken} />}
        {turn.ms !== undefined && <span>{turn.ms} ms</span>}
        {llm.map((e, i) => (
          <span key={i}>{e.model.replace(/^claude-/, "")}</span>
        ))}
        {tools.map((e, i) => (
          <span key={i} className="border border-primary px-1 text-primary-strong">
            {e.name}
          </span>
        ))}
        {guards.map((e, i) => (
          <span key={i} className="border border-warning bg-warning-soft px-1">
            {e.guard}
          </span>
        ))}
      </div>
      {(tools.length > 0 || guards.length > 0 || llm.length > 0) && (
        <details className="mt-2">
          <summary className="cursor-pointer font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Detalii
          </summary>
          <ul className="mt-2 space-y-2 font-mono text-[11px]">
            {(turn.events ?? [])
              .filter((e) => e.type !== "system_prompt")
              .map((e, i) => (
                <li key={i} className="border-l-2 border-border-muted pl-2">
                  <TraceLine event={e} />
                </li>
              ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function TraceLine({ event }: { event: ReceptionTraceEvent }) {
  switch (event.type) {
    case "llm":
      return (
        <span>
          model {event.model} · {event.ms} ms · {event.inputTokens}→{event.outputTokens} tokeni
          {event.text ? ` · „${event.text.slice(0, 160)}”` : ""}
        </span>
      );
    case "tool":
      return (
        <span className="block whitespace-pre-wrap break-words">
          tool {event.name} · {event.ms} ms{"\n"}
          intrare: {JSON.stringify(event.input)}
          {"\n"}
          {event.error ? `eroare: ${event.error}` : `rezultat: ${JSON.stringify(event.result).slice(0, 600)}`}
        </span>
      );
    case "guard":
      return (
        <span>
          guardrail {event.guard}
          {event.detail ? ` · ${event.detail}` : ""}
        </span>
      );
    default:
      return null;
  }
}

export function SpeakButton({ text }: { text: string }) {
  const [loading, setLoading] = React.useState(false);
  async function play(e: React.MouseEvent) {
    e.stopPropagation();
    setLoading(true);
    try {
      const res = await labSpeak({ text });
      if (!res.ok) {
        notify.error(res.message);
        return;
      }
      await new Audio(`data:audio/mpeg;base64,${res.audio}`).play();
    } finally {
      setLoading(false);
    }
  }
  return (
    <button
      type="button"
      onClick={play}
      disabled={loading}
      className="inline-flex items-center gap-1 border border-border-muted px-1 hover:border-primary"
      aria-label="Ascultă replica"
    >
      {loading ? <Loader2 className="size-3 animate-spin" /> : <Volume2 className="size-3" />} Ascultă
    </button>
  );
}
