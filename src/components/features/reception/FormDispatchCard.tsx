"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel } from "@/components/nm/input";
import { NMSwitch } from "@/components/nm/switch";
import {
  DISPATCHABLE_KINDS,
  type DispatchChannel,
  type DispatchableKind,
  type FormDispatchSettings,
} from "@/features/onboarding/dispatch-settings";
import { saveFormDispatchSettings } from "@/features/reception/server/actions";
import { notify } from "@/lib/toast";

// When and how the cabinet's forms reach a patient.
//
// The cabinet chooses TIMING and CHANNEL. It cannot switch a required consent
// off — the assignment engine decides which consents are owed from the law and
// the patient's record, so the consent row simply has no off switch rather than
// having one that is quietly ignored (the server refuses it too).

const KIND_LABEL: Record<DispatchableKind, string> = {
  consent: "Consimțăminte",
  previsit_intake: "Chestionar pre-consultație",
  admin_doc: "Documente administrative",
};

const KIND_HINT: Record<DispatchableKind, string> = {
  consent:
    "Obligatorii înainte de prima consultație. Se trimit întotdeauna — puteți schimba doar momentul și canalul.",
  previsit_intake:
    "Întrebările pe care medicul le vede completate înainte de consultație.",
  admin_doc: "Adeverințe, formulare de cabinet și alte documente ne-clinice.",
};

// E-mail only: there is no WhatsApp (ADR-0002).
const CHANNELS: { value: DispatchChannel; label: string }[] = [
  { value: "email", label: "Email" },
];

export function FormDispatchCard({ initial }: { initial: FormDispatchSettings }) {
  const [settings, setSettings] = React.useState(initial);
  const [saving, setSaving] = React.useState(false);

  const persist = async (next: FormDispatchSettings) => {
    setSaving(true);
    const result = await saveFormDispatchSettings(next);
    setSaving(false);
    if (!result.ok) {
      notify.error(result.error.message);
      return false;
    }
    notify.success("Setările au fost salvate.");
    return true;
  };

  // Save-per-edit, like the triage keywords card: local state moves only after
  // the server has accepted the change, so the screen never shows a setting the
  // database does not hold.
  const update = async (
    kind: DispatchableKind,
    patch: Partial<FormDispatchSettings["kinds"][DispatchableKind]>,
  ) => {
    const next: FormDispatchSettings = {
      ...settings,
      kinds: { ...settings.kinds, [kind]: { ...settings.kinds[kind], ...patch } },
    };
    if (await persist(next)) setSettings(next);
  };

  const toggleChannel = (kind: DispatchableKind, channel: DispatchChannel) => {
    const current = settings.kinds[kind].channels;
    const next = current.includes(channel)
      ? current.filter((c) => c !== channel)
      : [...current, channel];
    if (next.length === 0) {
      // Not a save the server would accept either: "send by no route" is a
      // silent no-op, and the off switch is what turning it off is for.
      notify.error("Păstrați cel puțin un canal. Pentru a opri, folosiți comutatorul.");
      return;
    }
    void update(kind, { channels: next });
  };

  return (
    <section className="flex h-full min-h-0 flex-col gap-5 border border-border-muted bg-card p-6">
      <div className="grid gap-1">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Trimiterea formularelor
        </h2>
        <p className="text-sm text-muted-foreground">
          Pacientul primește pe email un link personal cu formularele de
          completat înainte de consultație. Dacă are cont de pacient, le găsește
          și în portal. Ce nu apucă să completeze online poate fi completat la
          cabinet, pe tabletă.
        </p>
      </div>

      <div className="grid gap-4">
        {DISPATCHABLE_KINDS.map((kind) => {
          const rule = settings.kinds[kind];
          const locked = kind === "consent";
          return (
            <div key={kind} className="grid gap-3 border-t border-border-muted pt-4">
              <div className="flex items-start justify-between gap-4">
                <div className="grid gap-1">
                  <span className="text-sm">{KIND_LABEL[kind]}</span>
                  <span className="text-xs text-muted-foreground">{KIND_HINT[kind]}</span>
                </div>
                {locked ? (
                  <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                    Obligatoriu
                  </span>
                ) : (
                  <NMSwitch
                    checked={rule.enabled}
                    disabled={saving}
                    aria-label={`Trimite ${KIND_LABEL[kind]}`}
                    onCheckedChange={(checked) => void update(kind, { enabled: checked })}
                  />
                )}
              </div>

              {(rule.enabled || locked) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                      Canale
                    </span>
                    <div className="flex gap-2">
                      {CHANNELS.map((c) => (
                        <NMButton
                          key={c.value}
                          type="button"
                          size="sm"
                          variant={rule.channels.includes(c.value) ? "primary" : "ghost"}
                          disabled={saving}
                          onClick={() => toggleChannel(kind, c.value)}
                          hint={
                            rule.channels.includes(c.value)
                              ? `Nu mai trimiteți formularele prin ${c.label.toLowerCase()}`
                              : `Trimiteți formularele și prin ${c.label.toLowerCase()}`
                          }
                        >
                          {c.label}
                        </NMButton>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="grid gap-1">
                      <NMLabel htmlFor={`${kind}-after`} className="text-[11px]">
                        La câte ore după programare
                      </NMLabel>
                      <NMInput
                        id={`${kind}-after`}
                        type="number"
                        min={0}
                        max={720}
                        defaultValue={rule.afterRegistrationHours}
                        disabled={saving}
                        onBlur={(e) => {
                          const v = Number(e.currentTarget.value);
                          if (v !== rule.afterRegistrationHours) {
                            void update(kind, { afterRegistrationHours: v });
                          }
                        }}
                      />
                    </div>
                    <div className="grid gap-1">
                      <NMLabel htmlFor={`${kind}-before`} className="text-[11px]">
                        Reamintire cu ore înainte
                      </NMLabel>
                      <NMInput
                        id={`${kind}-before`}
                        type="number"
                        min={0}
                        max={720}
                        defaultValue={rule.beforeAppointmentHours}
                        disabled={saving}
                        onBlur={(e) => {
                          const v = Number(e.currentTarget.value);
                          if (v !== rule.beforeAppointmentHours) {
                            void update(kind, { beforeAppointmentHours: v });
                          }
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="grid gap-1 border-t border-border-muted pt-4 sm:max-w-[16rem]">
        <NMLabel htmlFor="ttl" className="text-[11px]">
          Linkul expiră după (zile)
        </NMLabel>
        <NMInput
          id="ttl"
          type="number"
          min={1}
          max={90}
          defaultValue={settings.invitationTtlDays}
          disabled={saving}
          onBlur={async (e) => {
            const v = Number(e.currentTarget.value);
            if (v === settings.invitationTtlDays) return;
            const next = { ...settings, invitationTtlDays: v };
            if (await persist(next)) setSettings(next);
          }}
        />
      </div>
    </section>
  );
}
