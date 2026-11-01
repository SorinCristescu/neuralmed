"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import {
  getDevices,
  handOverDevice,
} from "@/features/kiosk/server/actions";
import type { KioskDeviceRow } from "@/features/kiosk/server/session";
import { notify } from "@/lib/toast";

// Hand a tablet to a patient (W11 UI, plan phase E).
//
// ⚠️ THIS LIVES IN THE READINESS DRILL-IN, and that is the whole reason E
// depends on A. openSession needs `opened_by` — a named staff member — so it
// can only be triggered from a Clerk-authenticated surface. The drill-in is
// already the place a receptionist stands when they discover a patient has
// forms outstanding, so the hand-over belongs in the same breath.

export function HandOverButton({
  patientId,
  appointmentId,
}: {
  patientId: string;
  appointmentId: string;
}) {
  const router = useRouter();
  const [devices, setDevices] = React.useState<KioskDeviceRow[] | null>(null);
  const [deviceId, setDeviceId] = React.useState("");
  const [pending, setPending] = React.useState(false);

  // Loaded lazily on first interaction — a day's worth of drill-ins should not
  // each fetch the device list.
  async function load() {
    if (devices !== null) return;
    const result = await getDevices();
    if (!result.ok) {
      notify.error(result.error.message);
      return;
    }
    setDevices(result.devices);
  }

  async function handOver() {
    if (pending || !deviceId) return;
    setPending(true);
    try {
      const result = await handOverDevice({ deviceId, patientId, appointmentId });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Tableta a fost predată pacientului.");
      setDeviceId("");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  const available = (devices ?? []).filter((d) => d.active);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <NMSelect
        value={deviceId}
        onValueChange={setDeviceId}
        onOpenChange={(open) => {
          if (open) void load();
        }}
      >
        <NMSelectTrigger aria-label="Tabletă" className="min-w-48">
          <NMSelectValue placeholder="Predă o tabletă" />
        </NMSelectTrigger>
        <NMSelectContent>
          {available.length === 0 ? (
            <NMSelectItem value="none" disabled>
              Niciun dispozitiv înregistrat
            </NMSelectItem>
          ) : (
            available.map((d) => (
              // A device already with another patient is offered but marked:
              // handing it over CLOSES that session (session.ts), which is
              // correct but should never be a surprise.
              <NMSelectItem key={d.id} value={d.id}>
                {d.label}
                {d.inUse ? " · în uz" : ""}
              </NMSelectItem>
            ))
          )}
        </NMSelectContent>
      </NMSelect>

      <NMButton
        type="button"
        size="sm"
        onClick={handOver}
        disabled={pending || !deviceId || deviceId === "none"}
        hint="Tableta afișează formularele acestui pacient; o sesiune deschisă pe ea se închide"
        disabledHint={pending ? "Se predă…" : "Alegeți întâi o tabletă"}
      >
        {pending ? "Se predă…" : "Predă"}
      </NMButton>
    </div>
  );
}
