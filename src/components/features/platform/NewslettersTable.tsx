import type { NewsletterRow } from "@/features/platform/server/databases";

// Baze de date → Newslettere (superAdmin): the addresses collected by the
// newsletter form on /contact, newest first. Read-only.

const SOURCE_LABEL: Record<string, string> = { contact: "Pagina Contact" };
const LANG_LABEL: Record<string, string> = { ro: "Română", en: "Engleză" };

const fmt = (d: Date) =>
  d.toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

export function NewslettersTable({ rows }: { rows: NewsletterRow[] }) {
  const active = rows.filter((r) => !r.unsubscribedAt).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <p className="shrink-0 font-mono text-xs text-muted-foreground">
        {rows.length === 0
          ? "Nicio adresă încă."
          : `${rows.length} ${rows.length === 1 ? "adresă" : "adrese"} · ${active} ${active === 1 ? "activă" : "active"}`}
      </p>
      {rows.length === 0 ? (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          Adresele trimise prin formularul de newsletter de pe pagina Contact apar aici.
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto border border-border-muted">
          <table className="w-full border-collapse">
            <thead className="sticky top-0 bg-card">
              <tr className="border-b border-border-muted text-left">
                {["E-mail", "Limbă", "Sursă", "Înscris la", "Stare"].map((h) => (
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
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-dashed border-border-muted">
                  <td className="p-3 font-mono text-sm">{r.email}</td>
                  <td className="p-3 font-mono text-xs text-muted-foreground">{LANG_LABEL[r.lang] ?? r.lang}</td>
                  <td className="p-3 font-mono text-xs text-muted-foreground">{SOURCE_LABEL[r.source] ?? r.source}</td>
                  <td className="p-3 font-mono text-xs text-muted-foreground">{fmt(r.createdAt)}</td>
                  <td className="p-3 font-mono text-xs">
                    {r.unsubscribedAt ? (
                      <span className="text-faint">Dezabonat {fmt(r.unsubscribedAt)}</span>
                    ) : (
                      "Activ"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
