"use client";

import * as React from "react";

import { NMSwitch } from "@/components/nm/switch";
import { setClientService, setDemoService } from "@/features/platform/server/serviceSwitchActions";
import { SERVICE_LABEL, type TwilioService } from "@/features/platform/serviceSwitchesShape";
import { notify } from "@/lib/toast";

// Platform → Clienți: one Voce or WhatsApp switch (0103). Off = nothing goes
// through Twilio for that cabinet on that channel. The switch moves at once
// and snaps back if the server refuses.

export function ServiceSwitch({
  target,
  service,
  initial,
  canEdit,
  name,
}: {
  /** A client's practice id, or "demo" for the demo deployment's row. */
  target: string;
  service: TwilioService;
  initial: boolean;
  canEdit: boolean;
  /** For the accessible label: "Voce — Cabinet X". */
  name: string;
}) {
  const [on, setOn] = React.useState(initial);
  const [pending, setPending] = React.useState(false);

  async function change(next: boolean) {
    setOn(next);
    setPending(true);
    try {
      const result =
        target === "demo"
          ? await setDemoService({ service, enabled: next })
          : await setClientService({ practiceId: target, service, enabled: next });
      if (!result.ok) {
        setOn(!next);
        notify.error(result.message);
        return;
      }
      notify.success(`${SERVICE_LABEL[service]} ${next ? "pornit" : "oprit"} — ${name}.`);
    } catch {
      setOn(!next);
      notify.error("Nu s-a putut salva. Verificați conexiunea.");
    } finally {
      setPending(false);
    }
  }

  return (
    <NMSwitch
      checked={on}
      disabled={!canEdit || pending}
      onCheckedChange={(next) => void change(next)}
      aria-label={`${SERVICE_LABEL[service]} — ${name}`}
    />
  );
}
