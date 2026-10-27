"use client";

import * as React from "react";

import { PushDeviceToggle, type PushEnrolment } from "@/components/features/notifications/PushDeviceToggle";
import { NMButton } from "@/components/nm/button";
import { NMSwitch } from "@/components/nm/switch";
import type { PatientPrefs } from "@/features/portal/server/push";
import {
  enrolMyDevice,
  isMyDeviceEnrolled,
  setMyNotificationPrefs,
  withdrawMyDevice,
} from "@/features/portal/server/push-actions";
import { notify } from "@/lib/toast";

// Profil › Notificări in the portal (ticket #89): the app on the phone, push
// on this device, and the account's two preferences. The e-mails about a
// Programare and a document cannot be turned off; push and the recall can.

const ENROLMENT: PushEnrolment = {
  isEnrolled: isMyDeviceEnrolled,
  enrol: enrolMyDevice,
  withdraw: withdrawMyDevice,
  // The portal is the only audience on a patient's phone.
  releaseBrowser: true,
  serviceWorker: { url: "/portal-sw.js", scope: "/portal/" },
};

type InstallPrompt = Event & { prompt: () => Promise<void> };

function useInstall() {
  const [prompt, setPrompt] = React.useState<InstallPrompt | null>(null);
  const [platform, setPlatform] = React.useState<"ios" | "other" | "installed" | null>(null);
  React.useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    // Read once, after mount: the server cannot know the device.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlatform(standalone ? "installed" : ios ? "ios" : "other");
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPrompt);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);
  return { prompt, platform };
}

function InstallApp() {
  const { prompt, platform } = useInstall();
  if (platform === null) return null;
  if (platform === "installed") {
    return <p className="text-sm text-muted-foreground">Folosiți aplicația NeuralMed instalată pe acest telefon.</p>;
  }
  if (platform === "ios") {
    return (
      <div className="grid gap-2" data-doc="instalare-iphone">
        <p className="text-sm text-muted-foreground">
          Pe iPhone, instalați aplicația din Safari. Notificările push merg doar din aplicația instalată.
        </p>
        <ol className="grid list-decimal gap-1 pl-5 text-sm">
          <li>Deschideți portalul în Safari.</li>
          <li>Apăsați butonul Partajează (pătratul cu săgeata în sus), jos pe ecran.</li>
          <li>Alegeți „Adaugă pe ecranul principal”, apoi „Adaugă”.</li>
          <li>Deschideți aplicația NeuralMed de pe ecran și activați aici notificările.</li>
        </ol>
      </div>
    );
  }
  return prompt ? (
    <NMButton
      type="button"
      size="sm"
      className="w-fit"
      onClick={() => {
        void prompt.prompt();
      }}
    >
      Instalează aplicația
    </NMButton>
  ) : (
    <p className="text-sm text-muted-foreground">
      Din meniul browserului, alegeți „Instalează aplicația” sau „Adaugă pe ecranul de pornire”.
    </p>
  );
}

function PrefSwitch({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="flex items-start justify-between gap-4">
      <span className="grid gap-0.5">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </span>
      <NMSwitch id={id} checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

export function PortalNotifications({ prefs: initial }: { prefs: PatientPrefs }) {
  const [prefs, setPrefs] = React.useState(initial);
  const save = async (next: Partial<PatientPrefs>) => {
    const before = prefs;
    setPrefs({ ...prefs, ...next });
    const res = await setMyNotificationPrefs(next);
    if (!res.ok) {
      setPrefs(before);
      notify.error("Preferința nu a putut fi salvată.");
    }
  };

  return (
    <div className="grid gap-5 rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:border-border" data-doc="notificari-portal">
      <div className="grid gap-2">
        <span className="text-sm font-medium">Aplicația pe telefon</span>
        <InstallApp />
      </div>
      <PushDeviceToggle
        enrolment={ENROLMENT}
        description="Primiți pe acest telefon o notificare la fiecare programare, mutare, anulare, la mementoul de cu o zi înainte și la un document nou."
      />
      <PrefSwitch
        id="pref-push"
        label="Notificări push"
        hint="Pe toate dispozitivele contului. Emailurile despre programări și documente sosesc oricum."
        checked={prefs.push}
        onChange={(push) => void save({ push })}
      />
      <PrefSwitch
        id="pref-recall"
        label="Rechemare la control"
        hint="Un email când cabinetul vă recomandă un control. Îl puteți opri oricând."
        checked={prefs.recall}
        onChange={(recall) => void save({ recall })}
      />
    </div>
  );
}
