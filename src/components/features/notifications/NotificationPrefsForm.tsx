"use client";

import * as React from "react";
import { Volume2 } from "lucide-react";

import { subscribeToPush, unsubscribeFromPush } from "@/features/notifications/server/actions";
import { saveMyNotificationPrefs } from "@/features/notifications/server/prefsActions";
import {
  NON_DISABLEABLE_IN_APP,
  NOTIFICATION_META,
  NOTIFICATION_TYPES,
  MESSAGE_ONLY_TYPES,
  NOT_FOR_RECEPTION_TYPES,
  PHYSICIAN_ONLY_TYPES,
  type NotificationPrefs,
  type NotificationType,
} from "@/features/notifications/types";
import { PushDeviceToggle, type PushEnrolment } from "@/components/features/notifications/PushDeviceToggle";
import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel } from "@/components/nm/input";
import { NMSwitch } from "@/components/nm/switch";
import { playChime } from "@/lib/chime";
import { notify } from "@/lib/toast";

// Profil → Notificări. Two independent things, deliberately on one tab:
//
//  1. PushToggle — whether THIS DEVICE is enrolled for Web Push. Moved here
//     from the notifications page: enrolling a browser is a setting, not a
//     notification.
//  2. The routing matrix — which notification types reach which channels, for
//     this member on every device.
//
// They are related but not the same knob, which is why the copy says so: the
// Push column is inert until at least one device is enrolled.

// The practice audience: the subscription is recorded per member, and turning
// it off here also cancels the browser's subscription (as before the toggle
// was shared with the platform).
const PRACTICE_PUSH: PushEnrolment = {
  isEnrolled: async () => true,
  enrol: subscribeToPush,
  withdraw: (endpoint) => unsubscribeFromPush({ endpoint }),
  releaseBrowser: true,
};

function PushToggle() {
  return (
    <PushDeviceToggle
      enrolment={PRACTICE_PUSH}
      description="Alertele importante ajung pe acest dispozitiv chiar și când aplicația este închisă. Conținutul rămâne minimal — niciun nume de pacient și niciun detaliu clinic nu părăsesc aplicația."
    />
  );
}

// The single styled toggle for this tab — used both in the routing matrix and
// for the sound switch below, so the two cannot drift apart visually.
function ChannelSwitch({
  checked,
  disabled,
  id,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  id?: string;
  label: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex justify-center">
      {/* The row label is a <span>, not a <label>, so each switch carries its
          own accessible name — otherwise all three read identically. */}
      <NMSwitch
        id={id}
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onCheckedChange={onChange}
      />
    </div>
  );
}

export function NotificationPrefsForm({
  initial,
  isPhysician,
  canMessage = false,
  seesForms = true,
}: {
  initial: NotificationPrefs;
  isPhysician: boolean;
  /** The Recepție and the Admini: the Mesaje row (#90). */
  canMessage?: boolean;
  /** Everyone but the Recepție: the completed-forms row (#180). */
  seesForms?: boolean;
}) {
  const [prefs, setPrefs] = React.useState(initial);
  // See AssistantConfigForm: `initial` is a prop and never moves, so the
  // baseline for "changed" has to be state that a save can advance.
  const [saved, setSaved] = React.useState(initial);
  const [saving, setSaving] = React.useState(false);
  const dirty = JSON.stringify(prefs) !== JSON.stringify(saved);

  const types = NOTIFICATION_TYPES.filter(
    (t) =>
      (isPhysician || !PHYSICIAN_ONLY_TYPES.includes(t)) &&
      (canMessage || !MESSAGE_ONLY_TYPES.includes(t)) &&
      (seesForms || !NOT_FOR_RECEPTION_TYPES.includes(t)),
  );

  const set = (
    type: NotificationType,
    channel: "inApp" | "push" | "spoken",
    value: boolean,
  ) =>
    setPrefs((p) => ({ ...p, [type]: { ...p[type], [channel]: value } }));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    void saveMyNotificationPrefs(prefs)
      // The server returns the sanitized prefs — adopting them means the UI
      // always shows what is actually stored, never what was merely sent.
      .then((res) => {
        setPrefs(res.prefs);
        // Baseline follows the SANITIZED prefs the server returned, so the
        // form is clean against what is actually stored — not against what
        // was sent, which may differ.
        setSaved(res.prefs);
        notify.success("Preferințele de notificare au fost salvate.");
      })
      .catch(() => notify.error("Preferințele nu au putut fi salvate."))
      .finally(() => setSaving(false));
  };

  return (
    <div className="grid gap-8">
      <PushToggle />

      {/* No max-width: the tab itself is already constrained to half the page,
          so the form fills whatever that gives it. */}
      <form onSubmit={save} className="grid gap-5">
        <div className="grid gap-1">
          <NMLabel>Tipuri de notificări</NMLabel>
          {/* Not "activați un dispozitiv mai sus": PushToggle renders nothing
              when push is unconfigured or unsupported, and a note pointing at
              a control that is not there reads as a bug. */}
          <p className="text-xs text-muted-foreground">
            Alegeți pe ce canale ajunge fiecare tip.{" "}
            <span className="text-foreground">În aplicație</span> înseamnă lista
            de notificări și clopoțelul din bara de sus.{" "}
            <span className="text-foreground">În browser</span> înseamnă o
            alertă a browserului, care ajunge la dumneavoastră și când aplicația
            este închisă — are efect doar pe dispozitivele activate.
          </p>
        </div>

        <div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-6 gap-y-4">
          <span />
          {/* Labels describe WHERE the notification lands, not the transport:
              the stored keys stay `push` / `spoken`, but "În browser" and
              "Asistent AI" are what a doctor actually experiences. */}
          {["În aplicație", "În browser", "Asistent AI"].map((h) => (
            <span
              key={h}
              className="text-center font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground"
            >
              {h}
            </span>
          ))}

          {types.map((type) => {
            const row = prefs[type];
            const title = NOTIFICATION_META[type].title;
            const lockedInApp = NON_DISABLEABLE_IN_APP.includes(type);
            return (
              <React.Fragment key={type}>
                {/* One line per type. The lead-time field rides on the same
                    row as its label — it qualifies that notification, and
                    stacking it made the row twice as tall as its neighbours.
                    Caveats live in the notes below the table, not inline. */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-sm text-foreground">{title}</span>
                  {type === "appointment_upcoming" && (
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      <label htmlFor="lead-minutes">Cu câte minute înainte</label>
                      <NMInput
                        id="lead-minutes"
                        type="number"
                        min={1}
                        max={120}
                        value={prefs.appointment_upcoming.leadMinutes}
                        onChange={(e) =>
                          setPrefs((p) => ({
                            ...p,
                            appointment_upcoming: {
                              ...p.appointment_upcoming,
                              leadMinutes: Number(e.target.value),
                            },
                          }))
                        }
                        className="h-7 w-14 text-xs"
                      />
                    </span>
                  )}
                </div>
                <ChannelSwitch
                  checked={row.inApp}
                  // UI honesty only — mergePrefs on the server forces this
                  // back on regardless of what any client sends.
                  disabled={lockedInApp}
                  label={`${title} — în aplicație`}
                  onChange={(v) => set(type, "inApp", v)}
                />
                <ChannelSwitch
                  checked={row.push}
                  label={`${title} — în browser`}
                  onChange={(v) => set(type, "push", v)}
                />
                <ChannelSwitch
                  checked={row.spoken}
                  label={`${title} — asistent AI`}
                  onChange={(v) => set(type, "spoken", v)}
                />
              </React.Fragment>
            );
          })}
        </div>

        {/* Every caveat about the table lives here rather than inline, so the
            rows stay one line tall and scannable. */}
        <div className="grid gap-1.5">
          <NMLabel>Note</NMLabel>
          <ul className="grid list-disc gap-2.5 pl-4 text-xs leading-relaxed text-muted-foreground">
            <li>
              Alerta de urgență ajunge întotdeauna{" "}
              <span className="text-foreground">în aplicație</span> și nu poate
              fi dezactivată.
            </li>
            <li>
              Coloana <span className="text-foreground">Asistent AI</span> se va
              aplica atunci când asistentul vocal va putea anunța notificările.
              Preferința se salvează de pe acum.
            </li>
          </ul>
        </div>

        <section className="grid gap-3 border-t border-border-muted pt-5">
          <div className="grid gap-1">
            <NMLabel htmlFor="sound-enabled">Semnal sonor</NMLabel>
            <p className="text-xs text-muted-foreground">
              Un sunet scurt vă reamintește că aveți notificări deschise. Se
              repetă la intervalul ales cât timp rămâne ceva nerezolvat și se
              oprește singur când lista este goală.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="flex items-center gap-3">
              <ChannelSwitch
                id="sound-enabled"
                checked={prefs.sound.enabled}
                label="Semnal sonor"
                onChange={(enabled) =>
                  setPrefs((p) => ({ ...p, sound: { ...p.sound, enabled } }))
                }
              />
              <label htmlFor="sound-enabled" className="text-sm">
                Activează sunetul
              </label>
            </div>

            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <label htmlFor="sound-interval">Repetă la fiecare</label>
              <NMInput
                id="sound-interval"
                type="number"
                min={1}
                max={120}
                disabled={!prefs.sound.enabled}
                value={prefs.sound.intervalMinutes}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    sound: {
                      ...p.sound,
                      intervalMinutes: Number(e.target.value),
                    },
                  }))
                }
                className="h-8 w-16 text-sm"
              />
              <span>minute</span>
            </div>

            {/* Doubles as the unlock: browsers keep an AudioContext suspended
                until the page has seen a gesture, so pressing this is what
                lets the scheduled reminder be audible later in the session. */}
            <NMButton
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void playChime()}
              hint="Ascultați sunetul de amintire, așa cum va suna"
            >
              <Volume2 aria-hidden />
              Ascultă sunetul
            </NMButton>
          </div>
        </section>

        <NMButton
          type="submit"
          size="sm"
          disabled={saving || !dirty}
          className="w-fit"
          hint="Notificările urmează noile setări de acum"
          disabledHint={saving ? "Se salvează…" : "Nu ați schimbat nimic încă"}
        >
          {saving ? "Se salvează…" : "Salvează"}
        </NMButton>
      </form>
    </div>
  );
}
