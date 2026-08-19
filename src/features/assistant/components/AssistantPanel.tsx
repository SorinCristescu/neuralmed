"use client";

import * as React from "react";
import { useUser } from "@clerk/nextjs";
import { Volume2, VolumeX } from "lucide-react";

import { askAssistant } from "@/features/assistant/server/chatActions";
import type { AssistantCard } from "@/features/assistant/server/agent";
import type { AssistantConfig } from "@/features/assistant/server/config";
import { buildGreeting } from "@/features/assistant/greeting";
import { ResultCards } from "@/features/assistant/components/ResultCards";
import { VoiceButton } from "@/features/assistant/components/VoiceButton";
import { NMButton } from "@/components/nm/button";
import { NMInput } from "@/components/nm/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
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
  // Composed in the browser (the greeting), not part of the conversation the
  // model sees. It MUST be filtered out of the history: the Messages API
  // requires the first message to be from the user, so shipping an assistant
  // greeting as message #1 would fail every request.
  local?: boolean;
};

export function AssistantPanel({
  onClose,
  config,
}: {
  onClose: () => void;
  config: AssistantConfig | null;
}) {
  const { user } = useUser();
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [input, setInput] = React.useState("");
  const [thinking, setThinking] = React.useState(false);
  // Starts from the member's saved consent (assistant_config.spoken_phi), not
  // from false. The profile toggle is the DECISION ("clinical answers may be
  // spoken aloud"); this button is a per-session mute on top of it. Defaulting
  // to false made the profile setting look broken: a physician who enabled
  // spoken answers still got silence on every panel open, with nothing on
  // screen explaining why. Applied once, when config arrives (below), so a
  // deliberate mute is never stomped by a late fetch.
  const [speak, setSpeak] = React.useState(false);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);

  React.useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, thinking]);

  // Adopt the saved spoken-answers consent as this session's starting state.
  // Once only: after that the button owns it for the rest of the session.
  const speakInit = React.useRef(false);
  React.useEffect(() => {
    if (speakInit.current || !config) return;
    speakInit.current = true;
    if (config.spokenPhi) setSpeak(true);
  }, [config]);

  // Open on a greeting instead of an empty box. Seeded once, and only into the
  // FIRST slot — if the doctor has already started talking, a late-arriving
  // config must not push a "hello" into the middle of the conversation.
  const greeted = React.useRef(false);
  React.useEffect(() => {
    if (greeted.current || !config) return;
    greeted.current = true;
    setMessages((prev) =>
      prev.length > 0
        ? prev
        : [
            {
              role: "assistant",
              content: buildGreeting({
                assistantName: config.assistantName,
                honorific: config.honorific,
                // Surname is how a colleague would address them; Clerk may
                // hold neither, and the greeting drops the name if so.
                doctorName: user?.lastName ?? user?.firstName ?? null,
              }),
              local: true,
            },
          ],
    );
  }, [config, user?.lastName, user?.firstName]);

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
        // Setări no longer exists — the assistant config moved to Profil.
        notify.error(
          "Răspunsurile rostite necesită acordul din Profil → Asistent AI (răspunsuri clinice cu voce tare).",
        );
        return;
      }
      if (!res.ok) {
        // Was a bare `return`. The answer is on screen either way, but a
        // physician who turned spoken answers ON and hears nothing needs to
        // know the synthesis failed rather than assume the feature is broken.
        notify.error("Răspunsul nu a putut fi rostit — textul este pe ecran.");
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      audioRef.current?.pause();
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => URL.revokeObjectURL(url);
      // play() rejects when the browser blocks autoplay — also silent before.
      await audio.play().catch(() => {
        notify.error("Browserul a blocat redarea — atingeți ecranul și reîncercați.");
      });
    } catch {
      // Network/parse failure: the text answer is always on screen.
      notify.error("Răspunsul nu a putut fi rostit — textul este pe ecran.");
    }
  };

  const ask = (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || thinking) return;
    const next: ChatMessage[] = [
      ...messages,
      { role: "user", content: trimmed },
    ];
    setMessages(next);
    setInput("");
    setThinking(true);
    // What the server actually accepts (chatActions historySchema): 1–30
    // messages, each 1–4000 chars. The on-screen transcript can grow past all
    // of those in a long session, so the API gets a conforming WINDOW of it,
    // not the transcript itself:
    //  - drop the locally-composed greeting (the model never said it, and the
    //    API requires the history to start with a user message);
    //  - drop empty messages (a turn whose text came back blank);
    //  - keep the last 24 — older turns age out instead of poisoning every
    //    request after the 15th exchange with "Mesaj invalid";
    //  - clamp each message to the 4000-char cap;
    //  - after windowing, still start on a user message.
    const window = next
      .filter((m) => !m.local && m.content.trim().length > 0)
      .slice(-24)
      .map(({ role, content }) => ({ role, content: content.slice(0, 4000) }));
    while (window[0]?.role === "assistant") window.shift();
    void askAssistant({ history: window })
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
          {
            role: "assistant",
            content: "Asistentul nu a putut răspunde — reîncercați.",
          },
        ]),
      )
      .finally(() => setThinking(false));
  };

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    ask(input);
  };

  // One string for the tooltip and the accessible name.
  const speakLabel = speak
    ? "Oprește citirea răspunsurilor"
    : "Citește răspunsurile cu voce tare";

  return (
    <div className="fixed bottom-20 right-4 z-50 flex h-[calc(100vh-10rem)] w-lg max-w-[calc(100vw-2rem)] flex-col border border-border bg-background shadow-lg">
      <div className="flex items-center justify-between border-b border-border-muted px-4 py-2">
        {/* Speaker on the left with the title: it is the control used DURING a
            conversation, kept well away from the ✕ that ends one. */}
        <div className="flex items-center gap-3">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setSpeak((s) => !s)}
                aria-label={speakLabel}
                aria-pressed={speak}
                // Bare icon — colour alone carries the state, like the bell.
                className={`flex size-9 shrink-0 items-center justify-center transition-colors ${
                  speak
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {speak ? (
                  <Volume2 aria-hidden className="size-5" />
                ) : (
                  <VolumeX aria-hidden className="size-5" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="left" sideOffset={8}>
              {speakLabel}
            </TooltipContent>
          </Tooltip>
          <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
            Asistent · automat
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Închide asistentul"
          className="flex size-7 items-center justify-center text-muted-foreground hover:text-foreground"
        >
          ✕
        </button>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3">
        {messages.length === 0 ? (
          // Only until the config lands and the greeting takes this slot —
          // the greeting is now what introduces the assistant.
          <p className="p-2 font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Se încarcă…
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
                {m.cards && m.cards.length > 0 && (
                  <ResultCards cards={m.cards} />
                )}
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

      <form
        onSubmit={send}
        className="flex gap-2 border-t border-border-muted p-3"
      >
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
