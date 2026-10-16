"use client";

import * as React from "react";

import {
  getFollowupTemplates,
  scheduleFollowup,
} from "@/features/followup/server/actions";
import type { FollowupTemplate } from "@/features/followup/server/followups";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { notify } from "@/lib/toast";

// Post-confirmation follow-up dialog (TASK-060, FR-022, US-013). Opens once
// a note is confirmed: the physician can schedule ONE follow-up (a
// followup-kind form + how many days out) — 🔵 the human trigger — or skip.
// Either choice closes the flow and refreshes the (now read-only) visit view.

const DAY_OPTIONS = [3, 7, 14, 30] as const;

export function FollowupDialog({
  visitId,
  open,
  onDone,
}: {
  visitId: string;
  open: boolean;
  onDone: () => void;
}) {
  const [templates, setTemplates] = React.useState<FollowupTemplate[] | null>(
    null,
  );
  const [templateId, setTemplateId] = React.useState("");
  const [days, setDays] = React.useState<number>(7);
  const [saving, setSaving] = React.useState(false);

  // Load the practice's follow-up forms when the dialog first opens.
  React.useEffect(() => {
    if (!open) return;
    let live = true;
    void getFollowupTemplates()
      .then((res) => {
        if (!live) return;
        const list = res.ok ? res.templates : [];
        setTemplates(list);
        setTemplateId(list[0]?.id ?? "");
      })
      .catch(() => live && setTemplates([]));
    return () => {
      live = false;
    };
  }, [open]);

  const schedule = () => {
    if (saving || !templateId) return;
    setSaving(true);
    void scheduleFollowup({ visitId, templateId, days })
      .then((res) => {
        if (!res.ok) {
          notify.error(res.error);
          setSaving(false);
          return;
        }
        notify.success("Follow-up programat.");
        onDone();
      })
      .catch(() => {
        notify.error("Follow-up-ul nu a fost programat — reîncercați.");
        setSaving(false);
      });
  };

  return (
    <NMDialog open={open} onOpenChange={(o) => !o && onDone()}>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Programați un follow-up?</NMDialogTitle>
          <NMDialogDescription>
            Nota a fost confirmată. Puteți programa un mesaj de urmărire
            automat pentru pacient — sau puteți sări peste acest pas.
          </NMDialogDescription>
        </NMDialogHeader>

        {templates === null ? (
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Se încarcă formularele…
          </p>
        ) : templates.length === 0 ? (
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">
              Niciun formular de follow-up configurat. Adăugați unul din
              secțiunea Formulare pentru a programa urmăriri.
            </p>
            <NMDialogFooter>
              <NMButton variant="ghost" size="sm" onClick={onDone}>
                Închide
              </NMButton>
            </NMDialogFooter>
          </div>
        ) : (
          <div className="grid gap-4">
            <div className="grid gap-2">
              <NMLabel htmlFor="followup-template">Formular de follow-up</NMLabel>
              <NMSelect value={templateId} onValueChange={setTemplateId}>
                <NMSelectTrigger id="followup-template">
                  <NMSelectValue />
                </NMSelectTrigger>
                <NMSelectContent>
                  {templates.map((t) => (
                    <NMSelectItem key={t.id} value={t.id}>
                      {t.name}
                    </NMSelectItem>
                  ))}
                </NMSelectContent>
              </NMSelect>
            </div>

            <div className="grid gap-2">
              <NMLabel htmlFor="followup-days">Trimite peste</NMLabel>
              <NMSelect
                value={String(days)}
                onValueChange={(v) => setDays(Number(v))}
              >
                <NMSelectTrigger id="followup-days">
                  <NMSelectValue />
                </NMSelectTrigger>
                <NMSelectContent>
                  {DAY_OPTIONS.map((d) => (
                    <NMSelectItem key={d} value={String(d)}>
                      {d} zile
                    </NMSelectItem>
                  ))}
                </NMSelectContent>
              </NMSelect>
            </div>

            <NMDialogFooter>
              <NMButton variant="ghost" size="sm" onClick={onDone}>
                Sări peste
              </NMButton>
              <NMButton size="sm" disabled={saving || !templateId} onClick={schedule}>
                {saving ? "Se programează…" : "Programează follow-up"}
              </NMButton>
            </NMDialogFooter>
          </div>
        )}
      </NMDialogContent>
    </NMDialog>
  );
}
