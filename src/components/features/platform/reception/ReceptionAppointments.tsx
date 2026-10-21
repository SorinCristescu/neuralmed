"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { labAppointments, labReset, type LabAppointment } from "@/features/reception-lab/server/labActions";
import { notify } from "@/lib/toast";

// Configurare recepție → Programări: Cabinet Test Recepție's calendar. The
// appointments the current lab call touched are highlighted, so you see at a
// glance what the receptionist changed.

const STATUS: Record<string, string> = {
  booked: "programată",
  confirmed: "confirmată",
  checked_in: "sosit",
  completed: "încheiată",
  no_show: "neprezentat",
  cancelled: "anulată",
};
const CHANNEL: Record<string, string> = { phone_ai: "Telefon (AI)", whatsapp: "WhatsApp", staff: "Staff", portal: "Portal" };

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("ro-RO", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Bucharest",
  });

export function ReceptionAppointments({ touched }: { touched: Set<string> }) {
  const [data, setData] = React.useState<{ appointments: LabAppointment[]; cancelled: { id: string; startsAt: string }[] } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [reloadKey, setReloadKey] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    labAppointments().then((res) => {
      if (!live) return;
      if (res.ok) {
        setData({ appointments: res.appointments, cancelled: res.cancelled });
        setError(null);
      } else setError(res.message);
    });
    return () => {
      live = false;
    };
  }, [reloadKey]);

  async function reset() {
    setBusy(true);
    try {
      const res = await labReset();
      if (!res.ok) {
        notify.error(res.message);
        return;
      }
      notify.success(`Am șters ${res.appointments} programări de test.`);
      setReloadKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="font-mono text-xs text-amber-600 dark:text-amber-400">{error}</p>;
  if (!data) return <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">Se încarcă programările…</p>;

  const rows = [
    ...data.appointments,
    ...data.cancelled.map((c) => ({
      id: c.id,
      startsAt: c.startsAt,
      status: "cancelled",
      rescheduled: false,
      channel: "",
      physician: "",
      visitType: "",
      patient: "",
      known: false,
    })),
  ].sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <p className="font-mono text-xs leading-relaxed text-muted-foreground">
          Cabinet Test Recepție · ultimele 7 zile și următoarele 60 · {data.appointments.length} active,{" "}
          {data.cancelled.length} anulate. Evidențiate: atinse în apelul de test curent.
        </p>
        <div className="flex shrink-0 gap-2">
          <NMButton size="sm" variant="ghost" onClick={() => setReloadKey((k) => k + 1)}>
            Reîncarcă
          </NMButton>
          <NMButton size="sm" variant="danger" onClick={reset} disabled={busy}>
            Golește datele de test
          </NMButton>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto border border-border-muted">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-surface-card font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Ora</th>
              <th className="px-3 py-2">Pacient</th>
              <th className="px-3 py-2">Medic</th>
              <th className="px-3 py-2">Tip</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Canal</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center font-mono text-xs text-faint">
                  Nicio programare în cabinetul de test.
                </td>
              </tr>
            )}
            {rows.map((a) => (
              <tr
                key={a.id}
                className={`border-t border-border-muted ${touched.has(a.id) ? "bg-primary-soft" : ""} ${
                  a.status === "cancelled" ? "text-faint line-through" : ""
                }`}
              >
                <td className="px-3 py-2 whitespace-nowrap">{fmt(a.startsAt)}</td>
                <td className="px-3 py-2">
                  {a.patient || "—"}
                  {a.known && <span className="ml-2 border border-border-muted px-1 font-mono text-[10px]">pacient cunoscut</span>}
                </td>
                <td className="px-3 py-2">{a.physician || "—"}</td>
                <td className="px-3 py-2">{a.visitType || "—"}</td>
                <td className="px-3 py-2">
                  {STATUS[a.status] ?? a.status}
                  {a.rescheduled && <span className="ml-1 font-mono text-[10px] text-muted-foreground">(mutată)</span>}
                </td>
                <td className="px-3 py-2">{CHANNEL[a.channel] ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="font-mono text-[11px] leading-relaxed text-faint">
        „Golește” șterge programările, acțiunile pregătite și sesiunile cabinetului de test. Fișele de pacient rămân: aplicația
        nu are voie să șteargă fișe (integritatea datelor medicale), iar fiecare apel de test nou folosește alt număr.
      </p>
    </div>
  );
}
