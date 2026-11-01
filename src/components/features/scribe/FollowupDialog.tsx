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
import {
  FOLLOWUP_IN_PORTAL_RO,
  SUMMARY_IN_PORTAL_RO,
} from "@/features/portal/comesInPortal";
import { notify } from "@/lib/toast";

// Post-confirmation follow-up dialog (TASK-060, FR-022, US-013). Opens once
// a note is confirmed: the physician can schedule ONE follow-up (a
// followup-kind form + how many days out) — 🔵 the human trigger — or skip.
// Either choice closes the flow and refreshes the (now read-only) visit view.
//
// #93: the patient answers the follow-up in the portal, announced by e-mail
// and push. While the portal is off (PATIENT_ACCOUNTS_ENABLED) there is
// nothing to schedule, and the dialog says the follow-up comes in the portal.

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
  const [portal, setPortal] = React.useState(true);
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
        setPortal(res.ok ? res.portal : true);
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

  if (!portal) {
    return (
      <NMDialog open={open} onOpenChange={(o) => !o && onDone()}>
        <NMDialogContent>
          <NMDialogHeader>
            <NMDialogTitle>Nota a fost confirmată</NMDialogTitle>
            <NMDialogDescription>Nota rămâne în fișa pacientului.</NMDialogDescription>
          </NMDialogHeader>
          <ul className="grid gap-1 text-sm text-muted-foreground" data-doc="vine-in-portal">
            <li>{FOLLOWUP_IN_PORTAL_RO}</li>
            <li>{SUMMARY_IN_PORTAL_RO}</li>
          </ul>
          <NMDialogFooter close={false}>
            <NMButton size="sm" onClick={onDone} hint="Închide fereastra; nota rămâne în fișă">
              Am înțeles
            </NMButton>
          </NMDialogFooter>
        </NMDialogContent>
      </NMDialog>
    );
  }

  return (
    <NMDialog open={open} onOpenChange={(o) => !o && onDone()}>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Programați un follow-up?</NMDialogTitle>
          <NMDialogDescription>
            Nota a fost confirmată. Puteți programa câteva întrebări de
            urmărire pentru pacient: le primește în portal, anunțate pe email,
            iar răspunsurile vă ajung ca sarcină dacă cer atenție. Sau puteți
            sări peste acest pas.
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
            <NMDialogFooter closeSize="sm" />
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

            <NMDialogFooter close={false}>
              <NMButton
                variant="ghost"
                size="sm"
                onClick={onDone}
                hint="Fără follow-up de data aceasta; nota rămâne confirmată"
              >
                Sări peste
              </NMButton>
              <NMButton
                size="sm"
                disabled={saving || !templateId}
                onClick={schedule}
                hint="Pacientul primește întrebările în portal, anunțate pe email, după intervalul ales"
                disabledHint={saving ? "Se programează…" : "Alegeți întâi formularul de follow-up"}
              >
                {saving ? "Se programează…" : "Programează follow-up"}
              </NMButton>
            </NMDialogFooter>
          </div>
        )}
      </NMDialogContent>
    </NMDialog>
  );
}
