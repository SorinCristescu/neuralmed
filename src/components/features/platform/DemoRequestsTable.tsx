import { formatDatesRo } from "@/features/platform/demoSchema";
import type { DemoBookingRow } from "@/features/platform/server/demo";

// Baze de date → Cereri demo (superAdmin): every request sent through the
// "Programează o demonstrație" form on /contact, newest first. Read-only —
// the status is changed in Campanii.

const STATUS_LABEL: Record<string, string> = {
  new: "Nouă",
  confirmed: "Confirmată",
  done: "Ținută",
  cancelled: "Anulată",
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

const HEADERS = [
  "Cabinet",
  "Persoana de contact",
  "E-mail",
  "Telefon",
  "Oraș",
  "Adresa cabinetului",
  "Zile preferate",
  "Mesaj",
  "Stare",
  "Primită la",
];

export function DemoRequestsTable({ rows }: { rows: DemoBookingRow[] }) {
  const fresh = rows.filter((r) => r.status === "new").length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <p className="shrink-0 font-mono text-xs text-muted-foreground">
        {rows.length === 0
          ? "Nicio cerere încă."
          : `${rows.length} ${rows.length === 1 ? "cerere" : "cereri"} · ${fresh} ${fresh === 1 ? "nouă" : "noi"}`}
      </p>
      {rows.length === 0 ? (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          Cererile trimise prin formularul „Programează o demonstrație” de pe pagina Contact apar aici.
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto border border-border-muted">
          <table className="w-full border-collapse">
            <thead className="sticky top-0 bg-card">
              <tr className="border-b border-border-muted text-left">
                {HEADERS.map((h) => (
                  <th
                    key={h}
                    scope="col"
                    className="whitespace-nowrap p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-dashed border-border-muted align-top">
                  <td className="p-3 font-mono text-sm">
                    {r.practiceName}
                    {r.linkedToCampaign && (
                      <span className="block font-mono text-[10px] uppercase text-muted-foreground">în pipeline</span>
                    )}
                  </td>
                  <td className="p-3 font-mono text-xs">{r.contactName}</td>
                  <td className="p-3 font-mono text-xs">{r.email}</td>
                  <td className="whitespace-nowrap p-3 font-mono text-xs text-muted-foreground">{r.phone ?? "—"}</td>
                  <td className="p-3 font-mono text-xs text-muted-foreground">{r.city ?? "—"}</td>
                  <td className="p-3 font-mono text-xs text-muted-foreground">{r.address ?? "—"}</td>
                  <td className="p-3 font-mono text-xs">{r.preferredDates.length ? formatDatesRo(r.preferredDates) : "—"}</td>
                  <td className="max-w-64 p-3 font-mono text-xs text-muted-foreground">{r.message ?? "—"}</td>
                  <td className="whitespace-nowrap p-3 font-mono text-xs">{STATUS_LABEL[r.status] ?? r.status}</td>
                  <td className="whitespace-nowrap p-3 font-mono text-xs text-muted-foreground">{fmt(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
