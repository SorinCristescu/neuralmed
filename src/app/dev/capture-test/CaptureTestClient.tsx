"use client";

import * as React from "react";
import { createClient } from "@supabase/supabase-js";

import { Button } from "@/components/ui/button";

import { createChunkUploadUrl, listSessionChunks } from "./actions";

// PWA audio-capture interruption test (TASK-030, PRD § Open Questions Q3).
// Records with MediaRecorder in self-contained chunks (recorder restarted per
// chunk so every file is independently playable, incl. mp4 on iOS Safari),
// uploads each chunk to private storage via signed URLs, and logs every
// lifecycle event with a timestamp. Run the scenarios listed on the page on a
// real iPhone, then record the verdict in docs/decisions/ios-capture.md.

// Lazy — building without Supabase env vars (CI) must not throw at module
// evaluation; the client is only needed once an upload actually happens.
let supabaseClient: ReturnType<typeof createClient> | null = null;
const supabase = () =>
  (supabaseClient ??= createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  ));
const BUCKET = "capture-test";
const SESSION_KEY = "nm-capture-test-session";

// Session id survives reloads (localStorage) so an interruption test can
// re-verify server-side chunks. Tiny external store — same pattern as the
// theme store; avoids setState-in-effect.
let currentSession = "";
const sessionListeners = new Set<() => void>();
const getSession = () => {
  if (!currentSession) {
    currentSession = localStorage.getItem(SESSION_KEY) ?? "";
    if (!currentSession) {
      currentSession = crypto.randomUUID();
      localStorage.setItem(SESSION_KEY, currentSession);
    }
  }
  return currentSession;
};
const resetSession = () => {
  currentSession = crypto.randomUUID();
  localStorage.setItem(SESSION_KEY, currentSession);
  sessionListeners.forEach((l) => l());
};
const subscribeSession = (l: () => void) => {
  sessionListeners.add(l);
  return () => {
    sessionListeners.delete(l);
  };
};

// Next chunk index survives reloads too — resuming after an interruption
// must never reuse an already-uploaded path (signed uploads reject
// overwrites, which would read as spurious failures in the test evidence).
const nextChunkIndex = (sessionId: string) => {
  const key = `${SESSION_KEY}-index:${sessionId}`;
  const next = Number(localStorage.getItem(key) ?? "0");
  localStorage.setItem(key, String(next + 1));
  return next;
};

const MIME_CANDIDATES = [
  "audio/mp4",
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
];

type ChunkState = {
  index: number;
  bytes: number;
  status: "uploading" | "ok" | "failed";
  error?: string;
};

export function CaptureTestClient() {
  const sessionId = React.useSyncExternalStore(
    subscribeSession,
    getSession,
    () => "",
  );
  const [chunkSeconds, setChunkSeconds] = React.useState(60);
  const [recording, setRecording] = React.useState(false);
  const [elapsed, setElapsed] = React.useState(0);
  const [mimeType, setMimeType] = React.useState<string | null>(null);
  const [chunks, setChunks] = React.useState<ChunkState[]>([]);
  const [events, setEvents] = React.useState<string[]>([]);
  const [serverChunks, setServerChunks] = React.useState<
    { name: string; bytes: number }[] | null
  >(null);

  const streamRef = React.useRef<MediaStream | null>(null);
  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const rotateTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const stoppingRef = React.useRef(false);

  const log = React.useCallback((msg: string) => {
    const t = new Date().toISOString().slice(11, 23);
    setEvents((prev) => [`${t}  ${msg}`, ...prev].slice(0, 200));
  }, []);

  // The interruption evidence: page lifecycle events, timestamped.
  React.useEffect(() => {
    const onVisibility = () =>
      log(`visibilitychange → ${document.visibilityState}`);
    const onPageHide = () => log("pagehide");
    const onPageShow = () => log("pageshow (revenit în aplicație)");
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [log]);

  React.useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  async function uploadChunk(blob: Blob, index: number, mime: string) {
    const baseMime = mime.split(";")[0] as "audio/webm" | "audio/mp4" | "audio/ogg";
    setChunks((prev) => [
      ...prev,
      { index, bytes: blob.size, status: "uploading" },
    ]);
    const fail = (error: string) => {
      log(`chunk ${index}: upload EȘUAT — ${error}`);
      setChunks((prev) =>
        prev.map((c) => (c.index === index ? { ...c, status: "failed", error } : c)),
      );
    };
    try {
      const res = await createChunkUploadUrl({
        sessionId,
        chunkIndex: index,
        mimeType: baseMime,
      });
      if (!res.ok) return fail(res.error);
      const { error } = await supabase().storage
        .from(BUCKET)
        .uploadToSignedUrl(res.data.path, res.data.token, blob, {
          contentType: baseMime,
        });
      if (error) return fail(error.message);
      log(`chunk ${index}: încărcat (${(blob.size / 1024).toFixed(0)} KB)`);
      setChunks((prev) =>
        prev.map((c) => (c.index === index ? { ...c, status: "ok" } : c)),
      );
    } catch (err) {
      fail(String(err));
    }
  }

  function startRecorderSegment(stream: MediaStream, mime: string) {
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const index = nextChunkIndex(sessionId);
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) void uploadChunk(e.data, index, mime);
    };
    recorder.onerror = (e) => log(`MediaRecorder error: ${String(e)}`);
    recorder.onstop = () => {
      // Rotate into the next self-contained segment unless the user stopped.
      if (!stoppingRef.current && streamRef.current?.active) {
        startRecorderSegment(streamRef.current, mime);
      }
    };
    recorder.start();
    recorderRef.current = recorder;
  }

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m));
      if (!mime) {
        log("niciun format audio suportat de MediaRecorder");
        return;
      }
      setMimeType(mime);
      log(`înregistrare pornită (${mime}, segmente de ${chunkSeconds}s)`);

      const track = stream.getAudioTracks()[0];
      track.onmute = () => log("track MUTE (OS a suspendat microfonul)");
      track.onunmute = () => log("track UNMUTE (microfon reluat)");
      track.onended = () => log("track ENDED (OS a oprit microfonul)");

      stoppingRef.current = false;
      setChunks([]);
      setElapsed(0);
      setRecording(true);
      startRecorderSegment(stream, mime);
      rotateTimerRef.current = setInterval(() => {
        if (recorderRef.current?.state === "recording") {
          recorderRef.current.stop(); // onstop starts the next segment
        }
      }, chunkSeconds * 1000);
    } catch (err) {
      log(`getUserMedia refuzat/eșuat: ${String(err)}`);
    }
  };

  const stop = () => {
    stoppingRef.current = true;
    if (rotateTimerRef.current) clearInterval(rotateTimerRef.current);
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setRecording(false);
    log("înregistrare oprită de utilizator");
  };

  const verify = async () => {
    const res = await listSessionChunks(sessionId);
    if (!res.ok) {
      log(`verificare server eșuată: ${res.error}`);
      return;
    }
    setServerChunks(res.data.chunks);
    log(`server: ${res.data.chunks.length} chunk-uri persistate`);
  };

  const newSession = () => {
    resetSession();
    setChunks([]);
    setServerChunks(null);
    setEvents([]);
    log("sesiune nouă");
  };

  const mmss = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-lg font-semibold tracking-tight">
          Test captură audio (TASK-030)
        </h1>
        <p className="text-sm text-muted-foreground">
          Sesiune <code className="font-mono">{sessionId.slice(0, 8)}</code> ·
          format {mimeType ?? "—"} · segmente de {chunkSeconds}s
        </p>
      </header>

      <section className="space-y-3 border border-border-muted p-4">
        <div className="flex items-center gap-3">
          {recording ? (
            <Button variant="destructive" onClick={stop}>
              Oprește ({mmss})
            </Button>
          ) : (
            <Button onClick={start}>Pornește înregistrarea</Button>
          )}
          <Button variant="outline" onClick={verify}>
            Verifică pe server
          </Button>
          <Button variant="ghost" onClick={newSession} disabled={recording}>
            Sesiune nouă
          </Button>
          {recording && (
            <span className="flex items-center gap-2 text-sm text-destructive">
              <span className="inline-block size-2 animate-pulse bg-destructive" />
              REC
            </span>
          )}
        </div>
        {!recording && (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            Durată segment:
            <select
              className="border border-border-muted bg-background px-2 py-1 font-mono text-sm"
              value={chunkSeconds}
              onChange={(e) => setChunkSeconds(Number(e.target.value))}
            >
              <option value={15}>15s (test rapid)</option>
              <option value={30}>30s</option>
              <option value={60}>60s (producție)</option>
            </select>
          </label>
        )}
      </section>

      <section className="space-y-2 border border-border-muted p-4 text-sm">
        <h2 className="font-semibold">Scenarii de testat pe iPhone (Safari)</h2>
        <ol className="list-inside list-decimal space-y-1 text-muted-foreground">
          <li>Înregistrează 3+ segmente fără întrerupere — toate ajung pe server?</li>
          <li>Blochează ecranul 30s în timpul înregistrării, apoi deblochează.</li>
          <li>Primește un apel telefonic în timpul înregistrării (răspunde, închide).</li>
          <li>Treci în altă aplicație 30s, apoi revino.</li>
          <li>Închide tab-ul mid-segment, redeschide pagina, apasă „Verifică pe server”.</li>
        </ol>
        <p className="text-muted-foreground">
          După fiecare scenariu: câte segmente sunt pe server vs. câte au fost
          înregistrate local? Jurnalul de evenimente de mai jos arată exact ce a
          făcut sistemul de operare cu microfonul.
        </p>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2 border border-border-muted p-4">
          <h2 className="text-sm font-semibold">
            Chunk-uri locale ({chunks.length})
          </h2>
          <ul className="max-h-64 space-y-1 overflow-y-auto font-mono text-xs">
            {chunks.map((c) => (
              <li key={c.index} className="flex justify-between gap-2">
                <span>#{c.index} · {(c.bytes / 1024).toFixed(0)} KB</span>
                <span
                  className={
                    c.status === "ok"
                      ? "text-success"
                      : c.status === "failed"
                        ? "text-destructive"
                        : "text-muted-foreground"
                  }
                >
                  {c.status === "ok" ? "încărcat" : c.status === "failed" ? "eșuat" : "…"}
                </span>
              </li>
            ))}
            {chunks.length === 0 && (
              <li className="text-muted-foreground">— încă nimic —</li>
            )}
          </ul>
        </div>
        <div className="space-y-2 border border-border-muted p-4">
          <h2 className="text-sm font-semibold">
            Pe server ({serverChunks?.length ?? "?"})
          </h2>
          <ul className="max-h-64 space-y-1 overflow-y-auto font-mono text-xs">
            {(serverChunks ?? []).map((c) => (
              <li key={c.name} className="flex justify-between gap-2">
                <span>{c.name}</span>
                <span>{(c.bytes / 1024).toFixed(0)} KB</span>
              </li>
            ))}
            {serverChunks === null && (
              <li className="text-muted-foreground">apasă „Verifică pe server”</li>
            )}
            {serverChunks?.length === 0 && (
              <li className="text-muted-foreground">— gol —</li>
            )}
          </ul>
        </div>
      </section>

      <section className="space-y-2 border border-border-muted p-4">
        <h2 className="text-sm font-semibold">Jurnal evenimente</h2>
        <ul className="max-h-72 space-y-0.5 overflow-y-auto font-mono text-xs text-muted-foreground">
          {events.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
          {events.length === 0 && <li>— încă nimic —</li>}
        </ul>
      </section>
    </main>
  );
}
