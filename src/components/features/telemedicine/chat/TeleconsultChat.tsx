"use client";

import * as React from "react";
import { FileText, Paperclip, X } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { CHAT_ACCEPT, CHAT_MAX_BODY, checkChatFiles } from "@/features/telemedicine/chat";
import type { ChatMessage } from "@/features/telemedicine/server/chat";
import { getChat, getChatHead, prepareChatFiles, sendChatMessage } from "@/features/telemedicine/server/chat-actions";
import { formatAppTime } from "@/lib/datetime";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// The chat of a Teleconsultație (#254, Q-B6, Q-B11): the patient (portal) and
// the appointment's doctor (beside the Fișa), from the booking until the call
// ends. Text, images and PDFs (3 per message, 10 MB each). It polls a count
// every 5 s and reads the messages only when the count moves; files go
// straight to storage with signed URLs, the server checks them on send.

const POLL_MS = 5_000;

export function TeleconsultChat({
  appointmentId,
  side,
  otherName,
  dark = false,
  className,
}: {
  appointmentId: string;
  side: "patient" | "doctor";
  otherName: string;
  /** The doctor's call panel is dark. */
  dark?: boolean;
  className?: string;
}) {
  const [messages, setMessages] = React.useState<ChatMessage[] | null>(null);
  const [open, setOpen] = React.useState(true);
  const [text, setText] = React.useState("");
  const [files, setFiles] = React.useState<File[]>([]);
  const [sending, setSending] = React.useState(false);
  const count = React.useRef(-1);
  const end = React.useRef<HTMLDivElement>(null);
  const picker = React.useRef<HTMLInputElement>(null);

  const load = React.useCallback(async () => {
    const r = await getChat(side, appointmentId).catch(() => null);
    if (!r) return;
    setMessages(r.messages);
    setOpen(r.open);
    count.current = r.messages.length;
  }, [side, appointmentId]);

  React.useEffect(() => {
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        const h = await getChatHead(side, appointmentId).catch(() => null);
        if (stopped) return;
        if (h) {
          setOpen(h.open);
          if (h.count !== count.current) await load();
        }
      }
      if (!stopped) timer = window.setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [side, appointmentId, load]);

  React.useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages?.length]);

  function pick(list: FileList | null) {
    const next = [...files, ...Array.from(list ?? [])];
    const problem = checkChatFiles(next.map((f) => ({ mime: f.type, size: f.size })));
    if (problem) return notify.error(problem);
    setFiles(next);
  }

  async function send() {
    const body = text.trim();
    if ((!body && files.length === 0) || sending) return;
    setSending(true);
    try {
      let uploaded: { path: string; name: string }[] = [];
      if (files.length) {
        const prep = await prepareChatFiles(side, appointmentId, files.map((f) => ({ mime: f.type, size: f.size })));
        if (!prep.ok) return notify.error(prep.message);
        for (let i = 0; i < files.length; i++) {
          const res = await fetch(prep.uploads[i].signedUrl, {
            method: "PUT",
            body: files[i],
            headers: { "Content-Type": files[i].type, "x-upsert": "false" },
          });
          if (!res.ok) return notify.error("Un fișier nu s-a încărcat. Încercați din nou.");
        }
        uploaded = prep.uploads.map((u, i) => ({ path: u.path, name: files[i].name }));
      }
      const r = await sendChatMessage(side, appointmentId, body, uploaded);
      if (!r.ok) return notify.error(r.message);
      setText("");
      setFiles([]);
      await load();
    } finally {
      setSending(false);
    }
  }

  const muted = dark ? "text-[#9E9E9E]" : "text-muted-foreground";
  return (
    <section aria-label="Mesaje" className={cn("flex min-h-0 flex-col gap-2", className)} data-doc="chat-teleconsultatie">
      <ol className="grid min-h-0 flex-1 content-start gap-2 overflow-y-auto">
        {messages === null && <li className={cn("text-xs", muted)}>Se încarcă mesajele…</li>}
        {messages?.length === 0 && (
          <li className={cn("text-xs", muted)}>
            {open ? `Scrieți-i ${side === "patient" ? "medicului" : "pacientului"}; puteți atașa poze sau PDF.` : "Niciun mesaj."}
          </li>
        )}
        {messages?.map((m) => {
          const own = m.author === side;
          return (
            <li key={m.id} className={cn("grid max-w-[88%] gap-1", own ? "justify-self-end" : "justify-self-start")}>
              {m.body && (
                <p
                  className={cn(
                    "whitespace-pre-wrap break-words border px-2.5 py-1.5 text-sm",
                    own ? "border-primary bg-primary text-white" : dark ? "border-white/20 bg-white/5 text-white" : "border-border-muted bg-card",
                  )}
                >
                  {m.body}
                </p>
              )}
              {m.files.map((f) =>
                f.url && f.mime.startsWith("image/") ? (
                  <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="block">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a short signed storage URL */}
                    <img src={f.url} alt={f.name} className="max-h-40 border border-border-muted object-contain" />
                  </a>
                ) : (
                  <a
                    key={f.id}
                    href={f.url ?? undefined}
                    target="_blank"
                    rel="noreferrer"
                    className={cn(
                      "inline-flex items-center gap-1.5 border px-2 py-1 text-xs underline-offset-4 hover:underline",
                      dark ? "border-white/20 text-white" : "border-border-muted",
                    )}
                  >
                    <FileText className="size-3.5" aria-hidden />
                    {f.name}
                  </a>
                ),
              )}
              <span className={cn("font-mono text-[10px]", muted, own && "text-right")}>
                {own ? "Dumneavoastră" : otherName} · <time dateTime={m.createdAt}>{formatAppTime(m.createdAt, "d MMM, HH:mm")}</time>
              </span>
            </li>
          );
        })}
        <div ref={end} />
      </ol>
      {open ? (
        <form
          className="grid gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {files.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {files.map((f, i) => (
                <li
                  key={`${f.name}-${i}`}
                  className={cn("inline-flex items-center gap-1 border px-1.5 py-0.5 text-xs", dark ? "border-white/25 text-white" : "border-border")}
                >
                  {f.name}
                  <button type="button" aria-label={`Scoate ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                    <X className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-end gap-1.5">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              maxLength={CHAT_MAX_BODY}
              rows={1}
              aria-label="Mesaj"
              placeholder="Mesaj…"
              className={cn(
                "min-h-9 flex-1 resize-none border px-2 py-1.5 text-sm outline-none focus-visible:border-primary",
                dark ? "border-white/25 bg-transparent text-white placeholder:text-[#7D818B]" : "rounded-[var(--r-ctl,0px)] border-border bg-card",
              )}
            />
            <input
              ref={picker}
              type="file"
              accept={CHAT_ACCEPT}
              multiple
              hidden
              onChange={(e) => {
                pick(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              aria-label="Atașează poze sau PDF"
              onClick={() => picker.current?.click()}
              className={cn(
                "grid size-9 place-items-center border",
                dark ? "border-white/25 text-white hover:bg-white/10" : "border-border hover:bg-surface-card",
              )}
            >
              <Paperclip className="size-4" />
            </button>
            <NMButton type="submit" size="sm" disabled={sending || (!text.trim() && files.length === 0)}>
              {sending ? "…" : "Trimite"}
            </NMButton>
          </div>
        </form>
      ) : (
        <p className={cn("font-mono text-[11px] uppercase tracking-[0.04em]", muted)}>Mesajele s-au închis odată cu teleconsultația.</p>
      )}
    </section>
  );
}
