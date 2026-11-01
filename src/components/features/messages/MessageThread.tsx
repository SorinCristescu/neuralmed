"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { TriangleAlert } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { MESSAGE_BANNER, MESSAGE_MAX } from "@/features/messages/messages";
import { formatAppTime } from "@/lib/datetime";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// One thread of Mesaje (ticket #90), on both sides: the patient in the portal,
// the Recepție in the cabinet app. The banner stays above the thread, always.
// The reader's own Mesaje sit on the right, in indigo; the other side's on
// the left. Opening the thread marks the other side's Mesaje as read, and the
// thread refreshes on its own while it is on screen.
// Suport (#224) uses the same thread between a cabinet and the NeuralMed
// team, with its own banner, limit and names.

const REFRESH_MS = 20_000;

type Message = { id: string; author: string; body: string; createdAt: string; authorName: string | null };

export function MessageThread<M extends Message = Message>({
  messages,
  mine,
  unread,
  markRead,
  send,
  placeholder,
  empty,
  standardReply,
  inPortal = false,
  banner = MESSAGE_BANNER,
  maxLength = MESSAGE_MAX,
  sendHint,
  otherName,
  closedNote,
  renderExtra,
  ownName,
}: {
  messages: M[];
  /** Which side the reader is on. */
  mine: string;
  /** The other side's Mesaje not read yet: opening the thread reads them. */
  unread: number;
  markRead: () => Promise<void>;
  send: (body: string) => Promise<{ ok: boolean }>;
  placeholder: string;
  empty: string;
  /** The Recepție's «Răspuns standard: programați o consultație». */
  standardReply?: string;
  /** The portal: the composer stays above the phone's tab bar. */
  inPortal?: boolean;
  banner?: string;
  maxLength?: number;
  /** The send button's hint; Mesaje words it per side. */
  sendHint?: string;
  /** The other side's name when a message carries none. */
  otherName?: string;
  /** Set when the thread takes no more replies: shown instead of the composer. */
  closedNote?: string;
  /** Under a message's text (Suport's screenshots). */
  renderExtra?: (m: M) => React.ReactNode;
  /** The name under the reader's side, when that side has several people (the NeuralMed team). */
  ownName?: (m: M) => string;
}) {
  const router = useRouter();
  const [text, setText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const end = React.useRef<HTMLDivElement>(null);
  const box = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    if (unread > 0) void markRead();
    // markRead is a fresh closure each render; the count is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread]);

  React.useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  React.useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const id = window.setInterval(tick, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [router]);

  const body = text.trim();
  const tooLong = text.length > maxLength;

  const submit = async () => {
    if (!body || tooLong || sending) return;
    setSending(true);
    const res = await send(body);
    setSending(false);
    if (res.ok) {
      setText("");
    } else {
      notify.error("Mesajul nu a putut fi trimis. Încercați din nou.");
    }
  };

  return (
    <div className="grid gap-4" data-doc="fir-mesaje">
      <p
        role="note"
        className="flex items-start gap-2 rounded-[var(--r-card,0px)] border border-warning/40 bg-warning/10 p-3 text-xs leading-relaxed text-foreground"
      >
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        {banner}
      </p>

      <ol aria-label="Mesaje" className="grid gap-3">
        {messages.length === 0 && (
          <li className="rounded-[var(--r-card,0px)] border border-dashed border-border-muted p-6 text-center font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
            {empty}
          </li>
        )}
        {messages.map((m) => {
          const own = m.author === mine;
          return (
            <li key={m.id} className={cn("grid max-w-[85%] gap-1", own ? "justify-self-end" : "justify-self-start")}>
              <p
                className={cn(
                  "whitespace-pre-wrap break-words rounded-[var(--r-card,0px)] border px-3 py-2 text-sm leading-relaxed",
                  own ? "border-primary bg-primary text-white" : "border-border-muted bg-card",
                )}
              >
                {m.body}
              </p>
              {renderExtra?.(m)}
              <span className={cn("font-mono text-[10px] text-muted-foreground", own && "text-right")}>
                {own ? (ownName?.(m) ?? "Dumneavoastră") : (m.authorName ?? otherName ?? (m.author === "patient" ? "Pacientul" : "Recepția"))} ·{" "}
                <time dateTime={m.createdAt}>{formatAppTime(m.createdAt, "d MMM, HH:mm")}</time>
              </span>
            </li>
          );
        })}
      </ol>
      <div ref={end} />

      {closedNote ? (
        <p className="border-t border-border-muted pt-3 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">{closedNote}</p>
      ) : (
      <form
        className={cn(
          "sticky bottom-0 grid gap-2 border-t border-border-muted bg-[var(--p-ground,var(--background))] pb-4 pt-3",
          inPortal && "bottom-[calc(env(safe-area-inset-bottom)+76px)] lg:bottom-0",
        )}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor="mesaj-nou" className="sr-only">
          Mesaj nou
        </label>
        <textarea
          id="mesaj-nou"
          ref={box}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submit();
            }
          }}
          rows={3}
          placeholder={placeholder}
          aria-invalid={tooLong || undefined}
          className="min-h-20 w-full resize-y rounded-[var(--r-card,0px)] border border-border bg-card px-3 py-3 text-sm text-foreground outline-none transition-colors duration-150 placeholder:text-faint focus-visible:border-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring aria-invalid:border-destructive"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          {standardReply ? (
            <NMButton
              type="button"
              variant="ghost"
              size="sm"
              hint="Completează răspunsul-tip; îl puteți modifica înainte să-l trimiteți"
              onClick={() => {
                setText(standardReply);
                box.current?.focus();
              }}
            >
              Răspuns standard: programați o consultație
            </NMButton>
          ) : (
            <span className={cn("font-mono text-[10px] text-muted-foreground", tooLong && "text-danger-strong")}>
              {text.length > maxLength - 200 ? `${text.length} / ${maxLength}` : ""}
            </span>
          )}
          <NMButton
            type="submit"
            size="sm"
            disabled={!body || tooLong || sending}
            className="ml-auto"
            hint={
              sendHint ??
              (mine === "practice"
                ? "Pacientul îl vede în portal și primește o notificare; merge și ⌘/Ctrl + Enter"
                : "Mesajul ajunge la recepția cabinetului; merge și ⌘/Ctrl + Enter")
            }
            disabledHint={
              tooLong
                ? `Mesajul depășește ${maxLength} de caractere; scurtați-l`
                : sending
                  ? "Se trimite…"
                  : "Scrieți întâi mesajul"
            }
          >
            {sending ? "Se trimite…" : "Trimite"}
          </NMButton>
        </div>
      </form>
      )}
    </div>
  );
}
