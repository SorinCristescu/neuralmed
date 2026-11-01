"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  getRecordingPlayback,
  retryProcessing,
} from "@/features/scribe/server/actions";
import { NMButton } from "@/components/nm/button";
import { Hint } from "@/components/ui/hint";
import { notify } from "@/lib/toast";

// Flagged-pipeline recovery (TASK-076, PRD § Edge Cases — Scribe): retry
// processing (vendor recovered), listen to the preserved audio (decide
// whether it's worth retrying at all — the "garbage audio" row), or go
// manual. Copy per Voice & Tone: name the recovery path, never "Oops".

export function ProcessingRecovery({ visitId }: { visitId: string }) {
  const router = useRouter();
  const [retrying, setRetrying] = React.useState(false);
  const [loadingAudio, setLoadingAudio] = React.useState(false);
  const [chunks, setChunks] = React.useState<
    { index: number; url: string }[] | null
  >(null);

  async function handleRetry() {
    if (retrying) return;
    setRetrying(true);
    try {
      const result = await retryProcessing({ visitId });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success(
        "Procesarea a fost repornită — schița apare de regulă în câteva minute.",
      );
      router.refresh();
    } finally {
      setRetrying(false);
    }
  }

  async function handleLoadAudio() {
    if (loadingAudio || chunks) return;
    setLoadingAudio(true);
    try {
      const result = await getRecordingPlayback({ visitId });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      setChunks(result.data.chunks);
    } finally {
      setLoadingAudio(false);
    }
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <NMButton
          onClick={handleRetry}
          disabled={retrying}
          hint="Trimite din nou înregistrarea la transcriere și extragere"
        >
          {retrying ? "Se repornește…" : "Reîncearcă procesarea"}
        </NMButton>
        <NMButton
          variant="ghost"
          onClick={handleLoadAudio}
          disabled={loadingAudio}
          hint="Ascultați secvențele înregistrate, ca să scrieți nota după ele"
        >
          {loadingAudio ? "Se încarcă…" : "Ascultați înregistrarea"}
        </NMButton>
        <Hint text="Scrieți nota direct, fără schița scribului">
          <Link
            href={`/visits/${visitId}?manual=1`}
            className="text-sm underline underline-offset-4"
          >
            Documentați manual
          </Link>
        </Hint>
      </div>

      {chunks && (
        <div className="grid gap-2">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Secvențe audio ({chunks.length})
          </p>
          {chunks.map((chunk) => (
            <audio
              key={chunk.index}
              controls
              preload="none"
              src={chunk.url}
              className="w-full"
              aria-label={`Secvența audio ${chunk.index + 1}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
