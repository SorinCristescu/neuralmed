"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import {
  abortVisit,
  createVisitChunkUploadUrl,
  endVisit,
  getRecordingState,
  switchToManual,
} from "@/features/scribe/server/actions";
import {
  ChunkedRecorder,
  clearCaptureState,
  seedChunkIndex,
  storedChunkCount,
  storedElapsedSeconds,
  storeElapsedSeconds,
  subscribeCaptureState,
  VISIT_RECORDINGS_BUCKET,
  type ChunkMime,
} from "@/lib/capture/recorder";
import { dispatchScribeRecording } from "@/features/assistant/wake/coordinator";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { notify } from "@/lib/toast";
import { takeCallAudio, useCallAudioAvailable } from "@/lib/capture/call-audio";

// Capture surface (TASK-034, FR-006, PRD § UI/UX Visit — Capture & Review,
// capture mode): minimal — recording indicator + elapsed, pause/resume, end,
// abort (with confirmation), consent notice, manual-note escape hatch. Chunks upload directly to private
// storage as they close; the recorder engine lives in lib/capture/recorder.
//
// Interruption recovery: chunk index + elapsed clock persist per visit, so a
// killed tab resumes the same recording with at most one segment lost. The
// resume banner shows whenever a fresh mount finds already-claimed chunks.

const MAX_UPLOAD_ATTEMPTS = 3;

type ChunkUpload = {
  index: number;
  bytes: number;
  status: "uploading" | "ok" | "failed";
};

type Phase =
  | "idle"
  | "starting"
  | "recording"
  | "paused"
  | "finishing"
  | "aborting"
  | "switching";

// Thrown when retrying cannot help (visit no longer in progress) — must
// escape the retry loop's own catch.
class UploadAbort extends Error {}

async function uploadWithRetry(
  visitId: string,
  blob: Blob,
  index: number,
  mime: ChunkMime,
): Promise<void> {
  let lastError = "";
  for (let attempt = 1; attempt <= MAX_UPLOAD_ATTEMPTS; attempt++) {
    try {
      const res = await createVisitChunkUploadUrl({
        visitId,
        chunkIndex: index,
        mimeType: mime,
      });
      if (!res.ok) {
        if (res.error.code === "GONE") throw new UploadAbort(res.error.message);
        lastError = res.error.message;
      } else {
        // Loaded on the first upload, not with the page: the Supabase client
        // is ~50 KB gzip that only recording needs (bundle budget, TASK-080).
        const { storageBrowser } = await import("@/lib/storage/browser");
        const { error } = await storageBrowser()
          .storage.from(VISIT_RECORDINGS_BUCKET)
          .uploadToSignedUrl(res.data.path, res.data.token, blob, {
            contentType: mime,
          });
        if (!error) return;
        // Path already occupied — an earlier attempt of THIS upload landed
        // despite the reported error. Indices are seeded from the server's
        // ledger at recording start, so the only foreign occupant would be a
        // SECOND live session recording this visit concurrently — accepted
        // residual risk (PRD ranks two-device races P2; single-writer
        // session tokens can come with the review surface).
        if (/already exists|duplicate/i.test(error.message)) return;
        lastError = error.message;
      }
    } catch (err) {
      if (err instanceof UploadAbort) throw err;
      lastError = err instanceof Error ? err.message : String(err);
    }
    if (attempt < MAX_UPLOAD_ATTEMPTS) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
    }
  }
  throw new Error(lastError || "încărcare eșuată");
}

function mmss(totalSeconds: number): string {
  const m = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const s = String(totalSeconds % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export function CaptureView({
  visitId,
  patientName,
  uploadedCount,
  backHref,
}: {
  visitId: string;
  patientName: string;
  /** Chunks actually in storage at page load — the server's ledger. */
  uploadedCount: number;
  /** The patient record — where an aborted capture returns to. */
  backHref: string;
}) {
  const router = useRouter();
  const [phase, setPhase] = React.useState<Phase>("idle");
  const [uploads, setUploads] = React.useState<ChunkUpload[]>([]);
  const [interrupted, setInterrupted] = React.useState<string | null>(null);
  const [endFailed, setEndFailed] = React.useState(false);
  const [finishBlocked, setFinishBlocked] = React.useState(false);
  const [confirmAbort, setConfirmAbort] = React.useState(false);
  const [confirmFinish, setConfirmFinish] = React.useState(false);
  const [confirmManual, setConfirmManual] = React.useState(false);
  // localStorage is the source of truth for the elapsed clock and the chunk
  // count, so a killed tab picks both up on remount. SSR snapshot: 0.
  const resumeChunks = React.useSyncExternalStore(
    subscribeCaptureState,
    () => storedChunkCount(visitId),
    () => 0,
  );
  const elapsed = React.useSyncExternalStore(
    subscribeCaptureState,
    () => storedElapsedSeconds(visitId),
    () => 0,
  );

  const recorderRef = React.useRef<ChunkedRecorder | null>(null);
  // A Teleconsultație's call is on this page (#255).
  const teleconsult = useCallAudioAvailable();
  // Failed chunks keep their blob for manual retry; in-flight uploads are
  // awaited before endVisit so the pipeline never misses a closed segment.
  const failedBlobsRef = React.useRef(
    new Map<number, { blob: Blob; mime: ChunkMime }>(),
  );
  const inflightRef = React.useRef(new Set<Promise<void>>());
  // Set when the physician confirms an abort: the recorder's final segment
  // (stop() always flushes one) must be dropped, not uploaded.
  const discardRef = React.useRef(false);

  React.useEffect(() => {
    if (phase !== "recording") return;
    const t = setInterval(() => {
      storeElapsedSeconds(visitId, storedElapsedSeconds(visitId) + 1);
    }, 1000);
    return () => clearInterval(t);
  }, [phase, visitId]);

  // TASK-106: while the Scribe owns the microphone (any non-idle phase),
  // the assistant's continuous listening must auto-suspend — announce the
  // ownership window; the unmount cleanup releases it.
  React.useEffect(() => {
    const active = phase !== "idle";
    dispatchScribeRecording(active);
    return () => dispatchScribeRecording(false);
  }, [phase]);

  // Leaving the page mid-recording (navigation, tab close) must release the
  // microphone; persisted state already covers the resume path.
  React.useEffect(() => {
    return () => {
      void recorderRef.current?.stop();
    };
  }, []);

  const setUpload = React.useCallback(
    (index: number, patch: Partial<ChunkUpload>) => {
      setUploads((prev) =>
        prev.map((c) => (c.index === index ? { ...c, ...patch } : c)),
      );
    },
    [],
  );

  // The visit stopped being in_progress under us (ended in another tab or
  // device). Nothing recorded here can ever upload — stop the mic and let
  // the server page take over instead of leaving a stuck capture screen.
  const goneRef = React.useRef(false);
  const handleVisitGone = React.useCallback(
    (message: string) => {
      if (goneRef.current) return;
      goneRef.current = true;
      void recorderRef.current?.stop();
      recorderRef.current = null;
      notify.warning(message);
      router.refresh();
    },
    [router],
  );

  const handleChunk = React.useCallback(
    (blob: Blob, index: number, mime: ChunkMime) => {
      if (discardRef.current) return;
      setUploads((prev) => [
        ...prev,
        { index, bytes: blob.size, status: "uploading" },
      ]);
      const task = uploadWithRetry(visitId, blob, index, mime)
        .then(() => {
          failedBlobsRef.current.delete(index);
          setUpload(index, { status: "ok" });
        })
        .catch((err) => {
          setUpload(index, { status: "failed" });
          if (err instanceof UploadAbort) {
            // Not retryable and must NOT gate finish() — otherwise the
            // failed-chunk guard would forever block the GONE reconcile.
            handleVisitGone(err.message);
            return;
          }
          failedBlobsRef.current.set(index, { blob, mime });
        });
      inflightRef.current.add(task);
      void task.finally(() => inflightRef.current.delete(task));
    },
    [visitId, setUpload, handleVisitGone],
  );

  const retryChunk = (index: number) => {
    const failed = failedBlobsRef.current.get(index);
    if (!failed) return;
    failedBlobsRef.current.delete(index);
    setUploads((prev) => prev.filter((c) => c.index !== index));
    handleChunk(failed.blob, index, failed.mime);
  };

  const start = async () => {
    if (phase !== "idle") return;
    setPhase("starting");
    setInterrupted(null);
    setEndFailed(false);
    setFinishBlocked(false);
    // Never record below the server's ledger — a fresh or STALE browser
    // would otherwise reuse occupied chunk paths and lose audio. Fetched
    // live (not from page-load props): another device may have recorded
    // since this page was opened.
    try {
      const ledger = await getRecordingState({ visitId });
      if (!ledger.ok) {
        setPhase("idle");
        if (ledger.error.code === "GONE") handleVisitGone(ledger.error.message);
        else notify.error(ledger.error.message);
        return;
      }
      seedChunkIndex(visitId, ledger.data.nextIndex);
    } catch {
      setPhase("idle");
      notify.error(
        "Starea înregistrării nu a putut fi verificată — încercați din nou.",
      );
      return;
    }
    const recorder = new ChunkedRecorder({
      visitId,
      onChunk: handleChunk,
      onError: (msg) => notify.error(`Eroare de înregistrare: ${msg}`),
      onInterrupted: (reason) => setInterrupted(reason),
    });
    // Assigned before the await so unmount-during-permission-prompt still
    // reaches the recorder and releases the microphone.
    recorderRef.current = recorder;
    // A Teleconsultație on this page (#255): record the call's mix (the
    // doctor's microphone and the patient's voice), not the microphone alone.
    const call = takeCallAudio();
    try {
      await recorder.start(call ? { stream: call.stream, release: call.release } : undefined);
      setPhase(recorder.state === "recording" ? "recording" : "idle");
    } catch (err) {
      call?.release();
      recorderRef.current = null;
      setPhase("idle");
      notify.error(
        err instanceof Error && err.name === "NotAllowedError"
          ? "Accesul la microfon a fost refuzat — permiteți-l din setările browserului."
          : `Microfonul nu a putut fi pornit: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const pause = () => {
    recorderRef.current?.pause();
    setPhase("paused");
  };

  const resume = () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorder.resume();
    if (recorder.state !== "recording") {
      // The OS released the mic stream during the pause — the session can
      // only continue via a fresh start (indices keep counting up).
      void recorder.stop();
      recorderRef.current = null;
      setPhase("idle");
      notify.warning(
        "Microfonul a fost oprit de sistem — porniți din nou înregistrarea.",
      );
      return;
    }
    setInterrupted(null);
    setPhase("recording");
  };

  const finish = async () => {
    if (phase === "finishing") return;
    setPhase("finishing");
    setEndFailed(false);
    setFinishBlocked(false);
    try {
      // Flush the open segment, then let every closed chunk land in storage
      // before the pipeline is told the visit ended.
      await recorderRef.current?.stop();
      recorderRef.current = null;
      while (inflightRef.current.size > 0) {
        await Promise.allSettled([...inflightRef.current]);
      }
      if (failedBlobsRef.current.size > 0) {
        // Ending now would garbage-collect the failed blobs — audio loss the
        // pipeline could never recover. The visit stays open; the failed
        // segments keep their retry buttons.
        setPhase("idle");
        setFinishBlocked(true);
        notify.error(
          `${failedBlobsRef.current.size} ${failedBlobsRef.current.size === 1 ? "segment nu s-a încărcat" : "segmente nu s-au încărcat"} — reîncercați-le înainte de a încheia consultația.`,
        );
        return;
      }
      const result = await endVisit({ visitId });
      if (!result.ok) {
        if (result.error.code === "GONE") {
          // Already ended elsewhere (second tab/device) — reconcile with the
          // server instead of leaving a stuck capture screen. handleVisitGone
          // is once-guarded, so an UploadAbort that raced the drain doesn't
          // double-toast.
          clearCaptureState(visitId);
          handleVisitGone(result.error.message);
          return;
        }
        setPhase("idle");
        setEndFailed(true);
        notify.error(result.error.message);
        return;
      }
      clearCaptureState(visitId);
      notify.success(
        "Consultația s-a încheiat — schița notei apare în câteva minute.",
      );
      router.refresh();
    } catch (err) {
      recorderRef.current = null;
      setPhase("idle");
      setEndFailed(true);
      notify.error(
        `Încheierea vizitei a eșuat: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  // Abort (0077): everything recorded is deleted and nothing is transcribed.
  // Drop the mic and any pending segment first, let in-flight uploads settle
  // so the server's storage sweep sees every chunk that was going to land,
  // then close the visit as aborted and return to the patient record, where
  // "Începe consultația" starts a fresh one.
  const abort = async () => {
    if (phase === "aborting" || phase === "finishing" || phase === "switching") return;
    setPhase("aborting");
    discardRef.current = true;
    try {
      await recorderRef.current?.stop();
      recorderRef.current = null;
      while (inflightRef.current.size > 0) {
        await Promise.allSettled([...inflightRef.current]);
      }
      const result = await abortVisit({ visitId });
      if (!result.ok) {
        discardRef.current = false;
        if (result.error.code === "GONE") {
          clearCaptureState(visitId);
          handleVisitGone(result.error.message);
          return;
        }
        setPhase("idle");
        setConfirmAbort(false);
        notify.error(result.error.message);
        return;
      }
      failedBlobsRef.current.clear();
      clearCaptureState(visitId);
      setConfirmAbort(false);
      notify.success("Consultația a fost anulată — înregistrarea a fost ștearsă.");
      // replace() alone: a refresh() right after it re-fetches the CURRENT
      // (?visit=) URL and cancels the navigation back to the record.
      router.replace(backHref);
    } catch (err) {
      discardRef.current = false;
      recorderRef.current = null;
      setPhase("idle");
      setConfirmAbort(false);
      notify.error(
        `Anularea a eșuat: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  // "Consultație fără înregistrare": like abort, the mic stops and every
  // recorded segment is deleted — but the visit stays open and the surface
  // re-renders on the manual note form for this same consultation.
  const switchManual = async () => {
    if (phase === "aborting" || phase === "finishing" || phase === "switching") return;
    setPhase("switching");
    discardRef.current = true;
    try {
      await recorderRef.current?.stop();
      recorderRef.current = null;
      while (inflightRef.current.size > 0) {
        await Promise.allSettled([...inflightRef.current]);
      }
      const result = await switchToManual({ visitId });
      if (!result.ok) {
        discardRef.current = false;
        setPhase("idle");
        setConfirmManual(false);
        if (result.error.code === "GONE") {
          clearCaptureState(visitId);
          handleVisitGone(result.error.message);
          return;
        }
        notify.error(result.error.message);
        return;
      }
      failedBlobsRef.current.clear();
      clearCaptureState(visitId);
      setConfirmManual(false);
      // Same URL: the visit now has no recording, so the server renders the
      // manual form in place of this capture view.
      router.refresh();
    } catch (err) {
      discardRef.current = false;
      recorderRef.current = null;
      setPhase("idle");
      setConfirmManual(false);
      notify.error(
        `Trecerea la consultația fără înregistrare a eșuat: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const failedCount = uploads.filter((c) => c.status === "failed").length;
  const okCount = uploads.filter((c) => c.status === "ok").length;
  const recording = phase === "recording";
  // Chunks confirmed in storage: the server ledger at page load plus this
  // session's successful uploads. resumeChunks (claimed indices) also counts
  // segments that never landed — only used to detect an interrupted session.
  const serverChunks = uploadedCount + okCount;
  const hasCapture = serverChunks > 0 || resumeChunks > 0;
  // The "interrupted" banner is only for actual interruptions — a finish
  // blocked by failed uploads or a failed endVisit each get their own.
  const showResumeBanner =
    phase === "idle" && !endFailed && !finishBlocked && hasCapture;

  return (
    <div className="grid gap-6">
      {/* Consent notice (FR-006): shown for the whole capture session. */}
      <p className="border border-border-muted bg-surface-card p-4 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground" data-doc="aviz-inregistrare">
        {teleconsult
          ? "Se înregistrează teleconsultația: vocea dumneavoastră și a pacientului, cu acordul dat de pacient în portal. Sunetul se șterge după transcriere."
          : "Pacientul are consimțământ activ pentru înregistrare audio. Informați pacientul că această consultație este înregistrată."}
      </p>

      {showResumeBanner && (
        <div className="border border-warning bg-warning/10 p-4">
          <p className="font-mono text-xs uppercase tracking-[0.04em] text-warning">
            Înregistrarea a fost întreruptă
          </p>
          <p className="mt-1 text-sm text-foreground">
            {serverChunks > 0
              ? `${serverChunks} ${serverChunks === 1 ? "segment salvat" : "segmente salvate"} pe server — segmentul aflat în curs la întrerupere s-a pierdut (maximum 60 s).`
              : "Niciun segment nu a apucat să ajungă pe server."}{" "}
            Reluați înregistrarea — se continuă aceeași consultație.
          </p>
        </div>
      )}

      {endFailed && phase === "idle" && (
        <div className="border border-warning bg-warning/10 p-4">
          <p className="font-mono text-xs uppercase tracking-[0.04em] text-warning">
            Consultația nu a fost încheiată
          </p>
          <p className="mt-1 text-sm text-foreground">
            Segmentele înregistrate sunt în siguranță pe server. Reîncercați
            „Încheie consultația”.
          </p>
        </div>
      )}

      {finishBlocked && phase === "idle" && (
        <div className="border border-warning bg-warning/10 p-4">
          <p className="font-mono text-xs uppercase tracking-[0.04em] text-warning">
            Segmente neîncărcate
          </p>
          <p className="mt-1 text-sm text-foreground">
            Nimic nu s-a pierdut — reîncercați segmentele eșuate de mai jos,
            apoi apăsați din nou „Încheie consultația”.
          </p>
        </div>
      )}

      {interrupted && recording && (
        <p className="border border-warning bg-warning/10 p-4 font-mono text-xs uppercase tracking-[0.04em] text-warning">
          {interrupted} — verificați că înregistrarea continuă.
        </p>
      )}

      <section className="grid gap-6 border border-border-muted bg-card p-8">
        <div className="flex items-center gap-4">
          <span
            className={
              recording
                ? "inline-block size-3 animate-pulse bg-destructive"
                : "inline-block size-3 bg-border"
            }
            aria-hidden
          />
          <span className="font-mono text-3xl tabular-nums tracking-tight text-foreground">
            {mmss(elapsed)}
          </span>
          <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            {phase === "recording" && "Înregistrare activă"}
            {phase === "paused" && "Pauză"}
            {phase === "starting" && "Se pornește microfonul…"}
            {phase === "finishing" && "Se încarcă ultimele segmente…"}
            {phase === "aborting" && "Se anulează…"}
            {phase === "switching" && "Se șterge înregistrarea…"}
            {phase === "idle" &&
              (endFailed
                ? "Neîncheiată"
                : finishBlocked
                  ? "Segmente neîncărcate"
                  : showResumeBanner
                    ? "Întreruptă"
                    : "Pregătit de start")}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {phase === "idle" && (
            <NMButton
              onClick={start}
              hint={
                showResumeBanner
                  ? "Continuați înregistrarea întreruptă; ce s-a înregistrat deja rămâne"
                  : "Microfonul pornește; scribul ascultă consultația și scrie schița notei"
              }
            >
              {showResumeBanner ? "Reia înregistrarea" : "Pornește înregistrarea"}
            </NMButton>
          )}
          {phase === "starting" && (
            <NMButton disabled>Se pornește…</NMButton>
          )}
          {recording && (
            <NMButton
              variant="ghost"
              onClick={pause}
              hint="Opriți microfonul pentru moment; continuați când vreți"
            >
              Pauză
            </NMButton>
          )}
          {phase === "paused" && (
            <NMButton onClick={resume} hint="Microfonul pornește din nou, în aceeași consultație">
              Continuă înregistrarea
            </NMButton>
          )}
          {(recording ||
            phase === "paused" ||
            (phase === "idle" && (hasCapture || endFailed || finishBlocked))) && (
            <NMButton
              variant="danger"
              onClick={() => setConfirmFinish(true)}
              hint="Înregistrarea pleacă la transcriere; schița apare în câteva minute"
            >
              Încheie consultația
            </NMButton>
          )}
          {phase === "finishing" && (
            <NMButton variant="danger" disabled>
              Se finalizează…
            </NMButton>
          )}
          {/* Abort sits apart from the forward actions: it is the one button
              here that loses data, so it never lands where "Încheie" was. */}
          {/* Only once something was recorded — before that there is nothing
              to discard. */}
          {(recording || phase === "paused" || (phase === "idle" && hasCapture)) && (
            <NMButton
              variant="ghost"
              className="ml-auto text-destructive"
              onClick={() => setConfirmAbort(true)}
              hint="Înregistrarea se șterge și nu se trimite nimic; vi se cere confirmarea"
            >
              Anulează înregistrarea
            </NMButton>
          )}
          {phase === "aborting" && (
            <NMButton variant="ghost" className="ml-auto text-destructive" disabled>
              Se anulează…
            </NMButton>
          )}
        </div>

        {uploads.length > 0 && (
          <div className="grid gap-1">
            <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
              Segmente: {okCount} încărcate
              {failedCount > 0 && ` · ${failedCount} eșuate`}
            </p>
            {failedCount > 0 && (
              <ul className="grid gap-1">
                {uploads
                  .filter((c) => c.status === "failed")
                  .map((c) => (
                    <li
                      key={c.index}
                      className="flex items-center justify-between gap-2 border border-destructive/40 bg-destructive/5 px-3 py-2"
                    >
                      <span className="font-mono text-xs text-destructive">
                        Segmentul {c.index + 1} nu s-a încărcat
                      </span>
                      <NMButton
                        variant="ghost"
                        size="sm"
                        onClick={() => retryChunk(c.index)}
                        hint="Trimite din nou segmentul care nu s-a încărcat"
                      >
                        Reîncearcă
                      </NMButton>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Ending is one-way: the audio goes to transcription and the visit
          can take no more recording. Recording keeps running while the
          physician decides — finish() stops it. */}
      <NMDialog open={confirmFinish} onOpenChange={setConfirmFinish}>
        <NMDialogContent>
          <NMDialogHeader>
            <NMDialogTitle>Încheiați consultația?</NMDialogTitle>
            <NMDialogDescription>
              {elapsed > 0
                ? `Înregistrarea (${mmss(elapsed)}) se trimite pentru transcriere, iar schița notei apare în câteva minute în coada de revizuire.`
                : "Consultația se trimite pentru procesare, iar schița notei apare în câteva minute în coada de revizuire."}{" "}
              După încheiere nu mai puteți adăuga înregistrare la această
              consultație.
            </NMDialogDescription>
          </NMDialogHeader>
          <NMDialogFooter close={false}>
            <NMButton
              variant="ghost"
              onClick={() => setConfirmFinish(false)}
              hint="Înregistrarea continuă; nu se trimite nimic încă"
            >
              Înapoi la consultație
            </NMButton>
            <NMButton
              variant="danger"
              onClick={() => {
                setConfirmFinish(false);
                void finish();
              }}
              hint="După încheiere nu mai puteți adăuga înregistrare la această consultație"
            >
              Da, încheie consultația
            </NMButton>
          </NMDialogFooter>
        </NMDialogContent>
      </NMDialog>

      <NMDialog
        open={confirmAbort}
        onOpenChange={(open) => {
          if (phase !== "aborting") setConfirmAbort(open);
        }}
      >
        <NMDialogContent>
          <NMDialogHeader>
            <NMDialogTitle>Anulați înregistrarea?</NMDialogTitle>
            <NMDialogDescription>
              {elapsed > 0
                ? `Întreaga înregistrare (${mmss(elapsed)}) va fi ștearsă definitiv și nu se trimite nimic pentru transcriere.`
                : "Consultația va fi închisă fără să se trimită nimic pentru transcriere."}{" "}
              Pentru a documenta vizita va trebui să porniți consultația de la
              început.
            </NMDialogDescription>
          </NMDialogHeader>
          <NMDialogFooter close={false}>
            <NMButton
              variant="ghost"
              disabled={phase === "aborting"}
              onClick={() => setConfirmAbort(false)}
              hint="Înregistrarea rămâne; continuați consultația"
            >
              Înapoi la consultație
            </NMButton>
            <NMButton
              variant="danger"
              disabled={phase === "aborting"}
              onClick={abort}
              hint="Înregistrarea se șterge definitiv; consultația o porniți de la început"
            >
              {phase === "aborting" ? "Se șterge…" : "Da, șterge și anulează"}
            </NMButton>
          </NMDialogFooter>
        </NMDialogContent>
      </NMDialog>

      {/* Escape hatch (FR-006/FR-015): always visible. Switching deletes
          whatever was recorded and documents the visit by hand instead. */}
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Probleme cu înregistrarea sau pacientul nu dorește să fie înregistrat?
          Consultația pentru{" "}
          <span className="text-foreground">{patientName}</span> poate fi
          documentată și manual.
        </p>
        <NMButton
          variant="ghost"
          size="sm"
          disabled={phase === "finishing" || phase === "aborting" || phase === "switching"}
          onClick={() => setConfirmManual(true)}
          hint="Documentați vizita în formularul cabinetului, fără scrib; vi se cere confirmarea"
        >
          Consultație fără înregistrare
        </NMButton>
      </div>

      <NMDialog
        open={confirmManual}
        onOpenChange={(open) => {
          if (phase !== "switching") setConfirmManual(open);
        }}
      >
        <NMDialogContent>
          <NMDialogHeader>
            <NMDialogTitle>Continuați fără înregistrare?</NMDialogTitle>
            <NMDialogDescription>
              {hasCapture || elapsed > 0
                ? `Înregistrarea (${mmss(elapsed)}) se șterge definitiv și nu se trimite nimic pentru transcriere. `
                : "Nu se înregistrează nimic. "}
              Completați nota consultației manual, în formularul cabinetului.
            </NMDialogDescription>
          </NMDialogHeader>
          <NMDialogFooter close={false}>
            <NMButton
              variant="ghost"
              disabled={phase === "switching"}
              onClick={() => setConfirmManual(false)}
              hint="Rămâneți la înregistrare; nimic nu se șterge"
            >
              Înapoi la înregistrare
            </NMButton>
            <NMButton
              disabled={phase === "switching"}
              onClick={switchManual}
              hint="Ce s-a înregistrat se șterge; completați nota manual"
            >
              {phase === "switching" ? "Se șterge…" : "Da, completez manual"}
            </NMButton>
          </NMDialogFooter>
        </NMDialogContent>
      </NMDialog>
    </div>
  );
}
