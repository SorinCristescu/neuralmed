import { Badge } from "@/components/ui/badge";
import type { UserAccountRow } from "@/features/accounts/server/user-accounts";
import { ACCOUNT_STATUS_LABEL, type AccountStatus } from "@/features/accounts/statuses";

const HEADERS = ["Nume", "Contact", "Status", "Consimțământ contact", "Înregistrat"];

// Platform → Pacienți. Fills the rest of the page; only the rows scroll, under
// a sticky header. The header's bottom rule is an inset shadow: with
// border-collapse, a <tr> border scrolls away with the body.
export function UserAccountsTable({ users }: { users: UserAccountRow[] }) {
  if (users.length === 0) {
    return (
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Niciun pacient găsit.
      </p>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto overscroll-contain border border-border-muted">
      <table className="w-full border-collapse">
        <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--color-border-muted)]">
          <tr className="text-left">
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
          {users.map((u) => (
            <tr key={u.id} className="border-b border-dashed border-border-muted">
              <td className="p-3 text-sm font-medium">{u.fullName}</td>
              <td className="p-3 text-sm text-muted-foreground">{u.email || u.phone || "—"}</td>
              <td className="p-3">
                <Badge variant={u.status === "active" ? "default" : "secondary"}>
                  {ACCOUNT_STATUS_LABEL[u.status as AccountStatus] ?? u.status}
                </Badge>
              </td>
              <td className="p-3 text-sm">{u.contactConsent ? "Da" : "—"}</td>
              <td className="p-3 text-sm tabular-nums text-muted-foreground">
                {u.createdAt.toLocaleDateString("ro-RO")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
