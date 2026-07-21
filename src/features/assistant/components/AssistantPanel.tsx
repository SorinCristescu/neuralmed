"use client";

import * as React from "react";

import { askAssistant } from "@/features/assistant/server/chatActions";
import type { AssistantCard } from "@/features/assistant/server/agent";
import { ResultCards } from "@/features/assistant/components/ResultCards";
import { VoiceButton } from "@/features/assistant/components/VoiceButton";
import { NMButton } from "@/components/nm/button";
import { NMInput } from "@/components/nm/input";
import { notify } from "@/lib/toast";

// Assistant chat panel (TASK-102). Session-only conversation (nothing
// persisted); answers arrive whole with a thinking indicator.
// ponytail: non-streamed responses — the multi-tool agent loop delivers
// most latency before the first token anyway; add an SSE route if a real
// clinic finds the wait unacceptable.

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  cards?: AssistantCard[];
};

export function AssistantPanel({ onClose }: { onClose: () => void }) {
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [input, setInput] = React.useState("");
  const [thinking, setThinking] = React.useState(false);
  const [speak, setSpeak] = React.useState(false);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);

  React.useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, thinking]);

  // Spoken answer (TASK-104): server-gated on the member's spoken-PHI
  // opt-in — a 403 flips the toggle back off with an explanation.
  const playAnswer = async (text: string) => {
    try {
      const res = await fetch("/api/assistant/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (res.status === 403) {
        setSpeak(false);
        notify.error(
          "Răspunsurile rostite necesită acordul din Setări → Asistent (răspunsuri clinice cu voce tare).",
        );
        return;
      }
      if (!res.ok) return;
      const url = URL.createObjectURL(await res.blob());
      audioRef.current?.pause();
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => URL.revokeObjectURL(url);
      void audio.play();
    } catch {
      // Silent — the text answer is always on screen.
    }
  };

  const ask = (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || thinking) return;
    const next: ChatMessage[] = [...messages, { role: "user", content: trimmed }];
    setMessages(next);
    setInput("");
    setThinking(true);
    void askAssistant({
      history: next.map(({ role, content }) => ({ role, content })),
    })
      .then((res) => {
        setMessages((prev) => [
          ...prev,
          res.ok
            ? { role: "assistant", content: res.text, cards: res.cards }
            : { role: "assistant", content: res.error },
        ]);
        if (res.ok && speak && res.text) void playAnswer(res.text);
      })
      .catch(() =>
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: "Asistentul nu a putut răspunde — reîncercați." },
        ]),
      )
      .finally(() => setThinking(false));
  };

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    ask(input);
  };

  return (
    <div className="fixed bottom-20 right-4 z-50 flex h-[32rem] w-96 max-w-[calc(100vw-2rem)] flex-col border border-border bg-background shadow-lg">
      <div className="flex items-center justify-between border-b border-border-muted px-4 py-2">
        <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
          Asistent · automat
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setSpeak((s) => !s)}
            aria-label={speak ? "Oprește răspunsurile vocale" : "Pornește răspunsurile vocale"}
            title="Răspunsuri rostite (necesită acordul din setări)"
            className={`px-2 ${speak ? "text-primary" : "text-faint hover:text-foreground"}`}
          >
            🔊
          </button>
          <button
            onClick={onClose}
            aria-label="Închide asistentul"
            className="px-2 text-muted-foreground hover:text-foreground"
          >
            ✕
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3">
        {messages.length === 0 ? (
          <p className="p-2 text-sm text-muted-foreground">
            Întrebați-mă despre programul, pacienții, follow-up-urile sau
            facturile dumneavoastră. Sunt un asistent automat — văd doar
            datele dumneavoastră.
          </p>
        ) : (
          <div className="grid gap-3">
            {messages.map((m, i) => (
              <div key={i} className="grid gap-2">
                <div
                  className={`max-w-[85%] whitespace-pre-wrap p-2 text-sm ${
                    m.role === "user"
                      ? "justify-self-end bg-primary text-white"
                      : "justify-self-start bg-card"
                  }`}
                >
                  {m.content}
                </div>
                {m.cards && m.cards.length > 0 && <ResultCards cards={m.cards} />}
              </div>
            ))}
            {thinking && (
              <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                Se gândește…
              </p>
            )}
          </div>
        )}
      </div>

      <form onSubmit={send} className="flex gap-2 border-t border-border-muted p-3">
        <VoiceButton onTranscript={(text) => ask(text)} disabled={thinking} />
        <NMInput
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ce program am azi?"
          aria-label="Întrebare pentru asistent"
        />
        <NMButton type="submit" size="sm" disabled={thinking || !input.trim()}>
          Trimite
        </NMButton>
      </form>
    </div>
  );
}
