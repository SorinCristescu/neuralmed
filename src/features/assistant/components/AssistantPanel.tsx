"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Volume2, VolumeX } from "lucide-react";

import { readEvents } from "@/features/assistant/chatStream";
import type { TurnTrace } from "@/features/assistant/turnMemory";
import type { AssistantCard } from "@/features/assistant/server/agent";
import type { AssistantConfig } from "@/features/assistant/server/config";
import { buildGreeting } from "@/features/assistant/greeting";
import { lastNavigation, lastTour, withOrigin } from "@/features/assistant/navigation/cards";
import type { Tour } from "@/features/assistant/navigation/spotlight";
import { useUserView } from "@/lib/identity-view";
import { ResultCards } from "@/features/assistant/components/ResultCards";
import { useBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { VoiceButton } from "@/features/assistant/components/VoiceButton";
import { NMButton } from "@/components/nm/button";
import { NMInput } from "@/components/nm/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Hint } from "@/components/ui/hint";
import { notify } from "@/lib/toast";

// Assistant chat panel (TASK-102). Session-only conversation (nothing
// persisted); answers arrive whole with a thinking indicator.
// ponytail: non-streamed responses — the multi-tool agent loop delivers
// most latency before the first token anyway; add an SSE route if a real
// clinic finds the wait unacceptable.

/** How many recent answers send their tools back (#99). */
const TRACED_ANSWERS = 4;

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  cards?: AssistantCard[];
  /** The tools this answer used, sent back so the assistant remembers (#99). */
  trace?: TurnTrace[];
  /** The answer is still being written (#102): not part of the history yet. */
  streaming?: boolean;
  // Composed in the browser (the greeting), not part of the conversation the
  // model sees. It MUST be filtered out of the history: the Messages API
  // requires the first message to be from the user, so shipping an assistant
  // greeting as message #1 would fail every request.
  local?: boolean;
};

export function AssistantPanel({
  onClose,
  config,
  onTour,
  collapsed = false,
}: {
  onClose: () => void;
  config: AssistantConfig | null;
  /** A guided tour the answer asked for: the launcher runs the Spotlight,
   *  narrated when the doctor has the voice on. */
  onTour?: (tour: Tour, opts: { narrate: boolean }) => void;
  /** While a tour runs: the panel steps aside (state kept) so it never covers a target. */
  collapsed?: boolean;
}) {
  // Clerk user in the app; the active persona in the demo.
  const { user } = useUserView();
  const router = useRouter();
  // Where the doctor is, sent with each question for "ce văd aici?".
  const trail = useBreadcrumbTrail();
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [input, setInput] = React.useState("");
  const [thinking, setThinking] = React.useState(false);
  // Spoken answers start OFF on every open, regardless of the saved consent.
  // The assistant is used at a desk with a patient sitting across it, so the
  // voice must be an act the doctor performs in that room, not a preference
  // that follows them into it. assistant_config.spoken_phi stays the SERVER
  // gate (the TTS route 403s without it); this button is the control for the
  // session actually in front of them.
  const [speak, setSpeak] = React.useState(false);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = React.useRef<string | null>(null);
  const ttsAbortRef = React.useRef<AbortController | null>(null);
  // Read AFTER the awaits in playAnswer: synthesis takes a second or two, and
  // by the time the audio is ready the doctor may have muted or closed.
  const speakRef = React.useRef(false);

  // Silence, everywhere, immediately: cancels a synthesis still in flight AND
  // stops audio already playing. Both halves matter — muting only the element
  // leaves a pending request that starts talking a second later.
  const stopSpeaking = React.useCallback(() => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    speakRef.current = speak;
    if (!speak) stopSpeaking();
  }, [speak, stopSpeaking]);

  // The launcher renders this panel conditionally, so closing unmounts it. A
  // voice that keeps talking to a closed panel is the loudest possible bug.
  React.useEffect(() => stopSpeaking, [stopSpeaking]);

  React.useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, thinking]);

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
  const playAnswer = React.useCallback(async (text: string) => {
    stopSpeaking(); // one voice at a time — a new answer supersedes the old
    const controller = new AbortController();
    ttsAbortRef.current = controller;
    try {
      const res = await fetch("/api/assistant/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: controller.signal,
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
      const blob = await res.blob();
      // Muted or closed while the audio was being synthesized: the request
      // came back, but nobody is listening any more.
      if (!speakRef.current || controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        if (audioUrlRef.current === url) audioUrlRef.current = null;
      };
      // play() rejects when the browser blocks autoplay — also silent before.
      await audio.play().catch(() => {
        notify.error("Browserul a blocat redarea — atingeți ecranul și reîncercați.");
      });
    } catch (err) {
      // A deliberate stop (mute / close / superseded) is not a failure.
      if (err instanceof DOMException && err.name === "AbortError") return;
      // Network/parse failure: the text answer is always on screen.
      notify.error("Răspunsul nu a putut fi rostit — textul este pe ecran.");
    }
  }, [stopSpeaking]);

  // Speak the greeting when the doctor turns the voice ON. The panel itself
  // opens silent, so this fires on the toggle, not on mount — "activate the
  // voice" is the moment the assistant should say hello out loud.
  //
  // Keyed on `messages` rather than fired inside the seeding effect: the
  // greeting is only seeded while the panel is empty, and a setMessages
  // updater does not run synchronously, so this is the only place that knows
  // the greeting actually landed. Autoplay is satisfied because the toggle is
  // a click; playAnswer surfaces a toast if the browser blocks it anyway.
  const greetingSpoken = React.useRef(false);
  React.useEffect(() => {
    if (greetingSpoken.current || !speak) return;
    // ONLY while the greeting is still the whole conversation. messages[0] is
    // the greeting forever, so without the length check, switching the voice
    // on after a few exchanges would make the assistant say hello again.
    if (messages.length !== 1) return;
    const first = messages[0];
    if (!first?.local || first.role !== "assistant" || !first.content) return;
    greetingSpoken.current = true;
    // playAnswer only touches state after an await (its 403 branch), so it
    // cannot cascade a render out of this effect body; the ref guard means it
    // can never fire twice regardless.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void playAnswer(first.content);
  }, [messages, speak, playAnswer]);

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
    //  - the tools of the last few answers go along (#99), so "și ce analize
    //    are?" finds the patient of the previous turn; older ones are left
    //    out to keep the request small.
    const kept = next.filter((m) => !m.local && m.content.trim().length > 0).slice(-24);
    const recentAnswers = new Set(
      kept.filter((m) => m.role === "assistant").slice(-TRACED_ANSWERS),
    );
    const window = kept.map((m) => ({
      role: m.role,
      content: m.content.slice(0, 4000),
      ...(m.trace?.length && recentAnswers.has(m) ? { trace: m.trace } : {}),
    }));
    while (window[0]?.role === "assistant") window.shift();
    // The answer streams in (#102): a placeholder answer grows as the text
    // arrives; the cards, navigation, tour and voice wait for the end.
    const finish = (res: { ok: true; text: string; cards: AssistantCard[]; trace: TurnTrace[] } | { ok: false; error: string }) => {
      // Opening a screen changes nothing, so it happens at once. The panel
      // lives in the layout, outside the page, and stays open across it;
      // the card remembers where the doctor was, for "Înapoi".
      let cards = res.ok ? res.cards : undefined;
      const navigation = cards ? lastNavigation(cards) : null;
      if (cards && navigation) {
        cards = withOrigin(cards, `${location.pathname}${location.search}`);
        router.push(navigation.href);
      }
      const tour = cards ? lastTour(cards) : null;
      if (tour) onTour?.(tour, { narrate: speakRef.current });
      setMessages((prev) => [
        ...prev.slice(0, -1),
        res.ok
          ? { role: "assistant", content: res.text, cards, trace: res.trace }
          : { role: "assistant", content: res.error },
      ]);
      if (res.ok && speak && res.text) void playAnswer(res.text);
    };
    const showSoFar = (text: string) =>
      setMessages((prev) => [...prev.slice(0, -1), { role: "assistant", content: text, streaming: true }]);
    setMessages((prev) => [...prev, { role: "assistant", content: "", streaming: true }]);
    void (async () => {
      try {
        const res = await fetch("/api/assistant/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ history: window, page: { path: location.pathname, trail: trail.slice(0, 5) } }),
        });
        if (!res.ok || !res.body) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          finish({ ok: false, error: body?.error ?? "Asistentul nu a putut răspunde — reîncercați." });
          return;
        }
        let soFar = "";
        for await (const event of readEvents(res.body)) {
          if (event.type === "text") {
            soFar += event.delta;
            showSoFar(soFar);
          } else if (event.type === "reset") {
            soFar = "";
            showSoFar("");
          } else if (event.type === "done") {
            finish({ ok: true, text: event.text, cards: event.cards, trace: event.trace });
            return;
          } else {
            finish({ ok: false, error: event.error });
            return;
          }
        }
        finish({ ok: false, error: "Asistentul nu a putut răspunde — reîncercați." });
      } catch {
        finish({ ok: false, error: "Asistentul nu a putut răspunde — reîncercați." });
      } finally {
        setThinking(false);
      }
    })();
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
    <>
      {collapsed && (
        <p className="fixed bottom-20 right-4 z-50 border border-border bg-background px-3 py-2 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
          Ghid în curs · conversația revine la final
        </p>
      )}
      <div
        hidden={collapsed}
        className="fixed bottom-20 right-4 z-50 flex h-[calc(100vh-10rem)] w-lg max-w-[calc(100vw-2rem)] flex-col border border-border bg-background shadow-lg"
      >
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
          {/* Left: the ✕ sits in the panel's top-right corner. */}
          <Hint text="Închide asistentul; conversația curentă se încheie" side="left">
            <button
              type="button"
              onClick={onClose}
              aria-label="Închide asistentul"
              className="flex size-7 items-center justify-center text-muted-foreground hover:text-foreground"
            >
              ✕
            </button>
          </Hint>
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
              {messages.map((m, i) =>
                // An answer still empty is the "Se gândește…" line below.
                m.streaming && !m.content ? null : (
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
                ),
              )}
              {thinking && !messages[messages.length - 1]?.content && (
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
          <NMButton
            type="submit"
            size="sm"
            disabled={thinking || !input.trim()}
            hint="Trimite întrebarea; merge și tasta Enter"
            disabledHint={
              thinking ? "Asistentul răspunde la întrebarea anterioară" : "Scrieți întâi o întrebare"
            }
          >
            Trimite
          </NMButton>
        </form>
      </div>
    </>
  );
}
