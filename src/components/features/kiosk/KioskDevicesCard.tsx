"use client";

import * as React from "react";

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
import { createDevice, getDevices, revoke } from "@/features/kiosk/server/actions";
import { notify } from "@/lib/toast";

// Registering the waiting-room tablets.
//
// The actions have existed since W11 with no UI at all, so a practice could
// not pair a device without someone running SQL. This is that surface.
//
// ⚠️ THE PAIRING CODE IS SHOWN EXACTLY ONCE. Only its sha256 is stored, and
// enrolment rotates it — so it cannot be re-read, only re-issued by
// registering the device again. The dialog says so rather than letting an
// admin discover it by closing the box.

type Device = {
  id: string;
  label: string;
  active: boolean;
  lastSeenAt: string | Date | null;
};

export function KioskDevicesCard({ canManage }: { canManage: boolean }) {
  const [devices, setDevices] = React.useState<Device[] | null>(null);
  const [label, setLabel] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [issued, setIssued] = React.useState<{ label: string; token: string } | null>(
    null,
  );

  const load = React.useCallback(async () => {
    const result = await getDevices();
    setDevices(result.ok ? (result.devices as Device[]) : []);
  }, []);

  React.useEffect(() => {
    // Fetch on mount. The setState inside `load` runs AFTER an await, so it
    // cannot cascade a render out of this effect body — the rule cannot see
    // through the async boundary.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const onRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = label.trim();
    if (name.length < 2) {
      notify.error("Dați dispozitivului un nume, de exemplu: Tabletă recepție.");
      return;
    }
    setPending(true);
    const result = await createDevice({ label: name });
    setPending(false);
    if (!result.ok) {
      notify.error(result.error.message);
      return;
    }
    setLabel("");
    setIssued({ label: name, token: result.data.token });
    void load();
  };

  const onRevoke = async (device: Device) => {
    setPending(true);
    const result = await revoke({ deviceId: device.id });
    setPending(false);
    if (!result.ok) {
      notify.error(result.error.message);
      return;
    }
    // Revoking also closes any live session on that device — a tablet in a
    // patient's hands goes blank, which is the point.
    notify.success(`Dispozitivul ${device.label} a fost revocat.`);
    void load();
  };

  return (
    <section
      className="flex h-full min-h-0 flex-col gap-5 border border-border-muted bg-card p-6"
      data-doc="sectiune-tablete"
    >
      <div className="grid gap-1">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Tablete la cabinet
        </h2>
        <p className="text-sm text-muted-foreground">
          Pacientul completează pe tabletă ce nu a apucat să completeze acasă.
          Recepția identifică pacientul și îi predă dispozitivul din lista de azi.
        </p>
      </div>

      {canManage && (
        <form onSubmit={onRegister} className="flex flex-wrap items-end gap-3">
          <div className="grid min-w-[12rem] flex-1 gap-1">
            <NMLabel htmlFor="kiosk-label" className="text-[11px]">
              Nume dispozitiv
            </NMLabel>
            <NMInput
              id="kiosk-label"
              value={label}
              onChange={(e) => setLabel(e.currentTarget.value)}
              placeholder="Tabletă recepție"
              disabled={pending}
            />
          </div>
          <NMButton
            type="submit"
            size="sm"
            disabled={pending}
            hint="Primiți un cod de asociere, pe care îl introduceți pe tabletă"
          >
            Înregistrează
          </NMButton>
        </form>
      )}

      {devices === null ? (
        <p className="text-sm text-muted-foreground">Se încarcă…</p>
      ) : devices.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Niciun dispozitiv înregistrat.
        </p>
      ) : (
        <ul className="grid gap-px border border-border-muted bg-border-muted">
          {devices.map((d) => (
            <li
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-3 bg-card p-3"
            >
              <span className="grid min-w-0 gap-0.5">
                <span className="truncate text-sm">{d.label}</span>
                <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  {d.active ? "activ" : "revocat"}
                  {d.lastSeenAt
                    ? ` · văzut ${new Date(d.lastSeenAt).toLocaleDateString("ro-RO")}`
                    : " · niciodată conectat"}
                </span>
              </span>
              {canManage && d.active && (
                <NMButton
                  type="button"
                  size="sm"
                  variant="danger"
                  disabled={pending}
                  onClick={() => void onRevoke(d)}
                  hint="Tableta pierde accesul; o sesiune deschisă pe ea se închide"
                >
                  Revocă
                </NMButton>
              )}
            </li>
          ))}
        </ul>
      )}

      <NMDialog open={issued !== null} onOpenChange={(o) => !o && setIssued(null)}>
        <NMDialogContent>
          <NMDialogHeader>
            <NMDialogTitle>Cod de asociere</NMDialogTitle>
            <NMDialogDescription>
              Introduceți acest cod pe tabletă, la adresa /kiosk. Codul se afișează
              o singură dată — dacă îl pierdeți, înregistrați dispozitivul din nou.
            </NMDialogDescription>
          </NMDialogHeader>
          <p className="break-all border border-border-muted bg-surface p-3 font-mono text-sm">
            {issued?.token}
          </p>
          <NMDialogFooter close={false}>
            <NMButton
              type="button"
              onClick={() => setIssued(null)}
              hint="Codul nu se mai afișează după ce închideți"
            >
              Am notat codul
            </NMButton>
          </NMDialogFooter>
        </NMDialogContent>
      </NMDialog>
    </section>
  );
}
