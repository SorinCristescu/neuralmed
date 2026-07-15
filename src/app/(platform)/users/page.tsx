import { UserAccountsTable } from "@/components/features/platform/UserAccountsTable";
import { listUserAccounts } from "@/features/accounts/server/user-accounts";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Utilizatori" };

const STATUSES = ["active", "invited", "suspended", "deactivated"] as const;

// Server-rendered filter/sort/search via a GET form — the URL is the state, no
// client JS needed. Reads the tier1 account directory only (no PHI/tier2).
export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; sort?: string }>;
}) {
  await requirePlatformCap("users");
  const { q, status, sort } = await searchParams;
  const users = await listUserAccounts({
    q: q || undefined,
    status: status || undefined,
    sort: sort === "name" ? "name" : "recent",
  });

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-4 p-8">
        <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
          Utilizatori ({users.length})
        </h1>

        <form className="flex flex-wrap items-end gap-3" method="GET">
          <input
            type="search"
            name="q"
            defaultValue={q ?? ""}
            placeholder="Caută nume, email, telefon…"
            className="h-9 w-64 rounded-md border border-input bg-transparent px-3 text-sm"
          />
          <select
            name="status"
            defaultValue={status ?? ""}
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
          >
            <option value="">Toate statusurile</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            name="sort"
            defaultValue={sort ?? "recent"}
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
          >
            <option value="recent">Cele mai noi</option>
            <option value="name">Nume (A–Z)</option>
          </select>
          <button
            type="submit"
            className="h-9 rounded-md bg-primary px-4 font-mono text-xs uppercase tracking-[0.04em] text-white"
          >
            Filtrează
          </button>
        </form>

        <UserAccountsTable users={users} />
      </div>
    </main>
  );
}
