"use client";

import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { NMButton } from "@/components/nm/button";
import { setReceptionPhoneActive } from "@/features/platform/server/receptionNumberActions";
import { notify } from "@/lib/toast";

// Platform → Clienți → client. Records that the practice's declared reception
// number has actually been ported/purchased into our Twilio account. Until it
// is active, nothing routes to that practice.

export function ReceptionActivationToggle({
  practiceId,
  phone,
  active,
}: {
  practiceId: string;
  phone: string | null;
  active: boolean;
}) {
  const [isActive, setIsActive] = React.useState(active);
  const [pending, setPending] = React.useState(false);

  async function toggle() {
    if (pending) return;
    setPending(true);
    try {
      const next = !isActive;
      const result = await setReceptionPhoneActive({ practiceId, active: next });
      if (!result.ok) {
        notify.error(result.message);
        return;
      }
      setIsActive(next);
      notify.success(
        next ? "Numărul de recepție este activ." : "Numărul de recepție a fost dezactivat.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span className="font-mono text-[0.7rem] uppercase tracking-[0.04em] text-muted-foreground">
          Număr recepție
        </span>
        <span className="text-sm tabular-nums">{phone || "—"}</span>
        <Badge variant={isActive ? "default" : "secondary"}>
          {isActive ? "Activ" : "În așteptare"}
        </Badge>
      </div>
      <div>
        <NMButton
          type="button"
          size="sm"
          variant={isActive ? "ghost" : "primary"}
          disabled={pending || (!phone && !isActive)}
          onClick={toggle}
        >
          {pending
            ? "Se salvează…"
            : isActive
              ? "Dezactivează numărul"
              : "Marchează ca activ în Twilio"}
        </NMButton>
      </div>
    </div>
  );
}
