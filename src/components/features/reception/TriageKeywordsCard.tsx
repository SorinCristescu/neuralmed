"use client";

import * as React from "react";

import { saveTriageSettings } from "@/features/reception/server/actions";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMInput, NMLabel } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import { notify } from "@/lib/toast";

// Urgency keyword settings (TASK-083, FR-017 / PRD § UI/UX Settings):
// additions are free; disabling a SEEDED default requires typing the
// keyword back — deliberate friction, because every removal narrows the
// safety net that redirects emergencies to 112.

const CONFIRM_WORD_LABEL = "Scrieți cuvântul-cheie pentru confirmare";

export function TriageKeywordsCard({
  seeded,
  extraKeywords,
}: {
  seeded: { keyword: string; removed: boolean }[];
  extraKeywords: string[];
}) {
  const [extras, setExtras] = React.useState(extraKeywords);
  const [removed, setRemoved] = React.useState(
    () => new Set(seeded.filter((s) => s.removed).map((s) => s.keyword)),
  );
  const [newKeyword, setNewKeyword] = React.useState("");
  const [pendingRemoval, setPendingRemoval] = React.useState<string | null>(null);
  const [confirmText, setConfirmText] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  async function persist(next: { extras: string[]; removed: Set<string> }) {
    setSaving(true);
    try {
      const result = await saveTriageSettings({
        extraKeywords: next.extras,
        removedSeeded: [...next.removed],
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return false;
      }
      notify.success("Cuvintele-cheie au fost salvate.");
      return true;
    } finally {
      setSaving(false);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const keyword = newKeyword.trim();
    if (!keyword || saving) return;
    const next = [...new Set([...extras, keyword])];
    if (await persist({ extras: next, removed })) {
      setExtras(next);
      setNewKeyword("");
    }
  }

  async function handleRemoveExtra(keyword: string) {
    if (saving) return;
    const next = extras.filter((k) => k !== keyword);
    if (await persist({ extras: next, removed })) setExtras(next);
  }

  async function handleRestoreSeeded(keyword: string) {
    if (saving) return;
    const next = new Set(removed);
    next.delete(keyword);
    if (await persist({ extras, removed: next })) setRemoved(next);
  }

  async function handleConfirmRemoval() {
    if (!pendingRemoval || confirmText.trim() !== pendingRemoval || saving) return;
    const next = new Set(removed);
    next.add(pendingRemoval);
    if (await persist({ extras, removed: next })) {
      setRemoved(next);
      setPendingRemoval(null);
      setConfirmText("");
    }
  }

  return (
    <section className="flex h-full min-h-0 flex-col gap-5 border border-border-muted bg-card p-6" data-doc="sectiune-urgente">
      <div className="grid shrink-0 gap-1">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Cuvinte-cheie de urgență
        </h2>
        <p className="text-sm text-muted-foreground">
          Mesajele care conțin aceste cuvinte sunt redirecționate imediat către
          112 și către echipă — înaintea oricărui răspuns automat. Adăugările
          intră în vigoare la următorul mesaj primit.
        </p>
      </div>

      <div className="grid shrink-0 gap-2">
        <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
          Adăugate de cabinet ({extras.length})
        </p>
        {extras.length === 0 ? (
          <p className="text-sm text-faint">
            Niciun cuvânt propriu — lista implicită acoperă urgențele comune.
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {extras.map((keyword) => (
              <li
                key={keyword}
                className="flex items-center gap-2 border border-border-muted px-2 py-1 text-sm"
              >
                {keyword}
                <Hint text="Ștergeți cuvântul adăugat de cabinet">
                  <button
                    type="button"
                    onClick={() => handleRemoveExtra(keyword)}
                    className="text-faint hover:text-foreground"
                    aria-label={`Elimină „${keyword}"`}
                  >
                    ×
                  </button>
                </Hint>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={handleAdd} className="flex items-end gap-2">
          <div className="grid flex-1 gap-1">
            <NMLabel htmlFor="new-triage-keyword">Cuvânt sau expresie nouă</NMLabel>
            <NMInput
              id="new-triage-keyword"
              value={newKeyword}
              onChange={(e) => setNewKeyword(e.target.value)}
              placeholder="ex.: reacție alergică severă"
              maxLength={80}
            />
          </div>
          <NMButton
            type="submit"
            disabled={saving || !newKeyword.trim()}
            hint="Cuvântul intră în vigoare la următorul mesaj primit"
            disabledHint={saving ? "Se salvează…" : "Scrieți întâi cuvântul"}
          >
            Adaugă
          </NMButton>
        </form>
      </div>

      {/* Only the chips scroll — the count and the safety warning above them
          must stay visible while you disable defaults, since that warning is
          the whole reason the action has friction. */}
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <p className="shrink-0 font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
          Lista implicită ({seeded.length})
        </p>
        <p className="shrink-0 text-sm text-warning">
          Dezactivarea unui cuvânt implicit reduce acoperirea de siguranță —
          mesajele care îl conțin nu vor mai fi tratate ca urgențe.
        </p>
        <ul className="flex min-h-0 flex-1 flex-wrap content-start gap-2 overflow-y-auto pr-1">
          {seeded.map(({ keyword }) => {
            const isRemoved = removed.has(keyword);
            return (
              <li
                key={keyword}
                className={`flex items-center gap-2 border px-2 py-1 text-sm ${
                  isRemoved
                    ? "border-border-muted text-faint line-through"
                    : "border-border-muted"
                }`}
              >
                {keyword}
                {isRemoved ? (
                  <Hint text="Cuvântul redevine activ pentru urgențe">
                    <button
                      type="button"
                      onClick={() => handleRestoreSeeded(keyword)}
                      className="text-xs underline underline-offset-2"
                    >
                      reactivează
                    </button>
                  </Hint>
                ) : (
                  <Hint text="Dezactivați cuvântul; vi se cere confirmarea">
                    <button
                      type="button"
                      onClick={() => {
                        setPendingRemoval(keyword);
                        setConfirmText("");
                      }}
                      className="text-faint hover:text-foreground"
                      aria-label={`Dezactivează „${keyword}"`}
                    >
                      ×
                    </button>
                  </Hint>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <NMDialog
        open={pendingRemoval !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRemoval(null);
        }}
      >
        <NMDialogContent>
          <NMDialogHeader>
            <NMDialogTitle>Dezactivați un cuvânt-cheie de siguranță?</NMDialogTitle>
            <NMDialogDescription>
              Mesajele care conțin „{pendingRemoval}” nu vor mai fi
              redirecționate automat către 112. Acest pas reduce acoperirea de
              siguranță a recepției automate.
            </NMDialogDescription>
          </NMDialogHeader>
          <div className="grid gap-2">
            <NMLabel htmlFor="confirm-removal">{CONFIRM_WORD_LABEL}</NMLabel>
            <NMInput
              id="confirm-removal"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={pendingRemoval ?? ""}
              autoComplete="off"
            />
          </div>
          <NMDialogFooter>
            <NMButton
              variant="danger"
              disabled={saving || confirmText.trim() !== pendingRemoval}
              onClick={handleConfirmRemoval}
              hint="Mesajele cu acest cuvânt nu mai sunt trimise automat la 112"
              disabledHint={saving ? "Se salvează…" : "Tastați întâi cuvântul, exact"}
            >
              Dezactivează
            </NMButton>
          </NMDialogFooter>
        </NMDialogContent>
      </NMDialog>
    </section>
  );
}
