"use client";

import * as React from "react";

import { NMSwitch } from "@/components/nm/switch";
import { setTeleconsultSpecialty } from "@/features/telemedicine/server/platformActions";
import type { SpecialtySwitch, TeleconsultSpecialtyRow } from "@/features/telemedicine/server/specialties";
import { notify } from "@/lib/toast";

// Platformă › Teleconsultații › Specialități (#250): the specialties of HG
// 1133/2022 with the Platform's two switches. Every row moves at once and
// snaps back if the server refuses; only superAdmin can flip them.

const SWITCH_LABEL: Record<SpecialtySwitch, { on: string; off: string; aria: string }> = {
  enabled: { on: "permisă", off: "oprită", aria: "Permisă" },
  inPersonFirst: {
    on: "cere prima consultație la cabinet",
    off: "nu mai cere prima consultație la cabinet",
    aria: "Prima consultație la cabinet obligatorie",
  },
};

function SpecialtySwitchCell({
  row,
  which,
  canEdit,
}: {
  row: TeleconsultSpecialtyRow;
  which: SpecialtySwitch;
  canEdit: boolean;
}) {
  const [on, setOn] = React.useState(row[which]);
  const [pending, setPending] = React.useState(false);

  async function change(next: boolean) {
    setOn(next);
    setPending(true);
    try {
      const result = await setTeleconsultSpecialty({ code: row.specialtyCode, which, value: next });
      if (!result.ok) {
        setOn(!next);
        notify.error(result.message);
        return;
      }
      notify.success(`${row.name}: ${next ? SWITCH_LABEL[which].on : SWITCH_LABEL[which].off}.`);
    } catch {
      setOn(!next);
      notify.error("Nu s-a putut salva. Verificați conexiunea.");
    } finally {
      setPending(false);
    }
  }

  return (
    <NMSwitch
      size="sm"
      checked={on}
      disabled={!canEdit || pending}
      onCheckedChange={(next) => void change(next)}
      aria-label={`${SWITCH_LABEL[which].aria} — ${row.name}`}
    />
  );
}

export function TeleconsultSpecialtiesTable({
  rows,
  canEdit,
}: {
  rows: TeleconsultSpecialtyRow[];
  canEdit: boolean;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto overscroll-contain border border-border-muted">
      <table className="w-full border-collapse">
        <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--color-border-muted)]">
          <tr className="text-left">
            {["Specialitate", "În HG 1133", "Permisă", "Prima consultație la cabinet obligatorie"].map((h) => (
              <th
                key={h}
                scope="col"
                className="p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.specialtyCode} className="border-b border-dashed border-border-muted align-middle">
              <td className="p-3 text-sm">{row.name}</td>
              <td className="p-3 font-mono text-xs text-muted-foreground">
                {row.hgLetter}) {row.hgName}
              </td>
              <td className="p-3">
                <SpecialtySwitchCell row={row} which="enabled" canEdit={canEdit} />
              </td>
              <td className="p-3">
                <SpecialtySwitchCell row={row} which="inPersonFirst" canEdit={canEdit} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
