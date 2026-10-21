import { UserAccountFilters } from "@/components/features/platform/UserAccountFilters";
import { UserAccountsTable } from "@/components/features/platform/UserAccountsTable";
import { ACCOUNT_STATUSES } from "@/features/accounts/statuses";
import { listUserAccounts } from "@/features/accounts/server/user-accounts";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Pacienți" };

// Filter/sort/search are server-side with the URL as the state; the filter
// row only rewrites the URL. Reads the tier1 account directory only (no
// PHI/tier2).
export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; sort?: string }>;
}) {
  await requirePlatformCap("users");
  const { q, status, sort } = await searchParams;
  const statusFilter = ACCOUNT_STATUSES.find((s) => s === status);
  const sortKey = sort === "name" ? "name" : "recent";
  const users = await listUserAccounts({ q: q || undefined, status: statusFilter, sort: sortKey });

  return (
    // The page never scrolls: the title and filters stay, the table's rows
    // scroll under its own header.
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-8">
        <h1 className="shrink-0 font-mono text-sm font-medium uppercase tracking-[0.04em]">
          Pacienți ({users.length})
        </h1>

        <UserAccountFilters q={q ?? ""} status={statusFilter ?? "all"} sort={sortKey} />

        <UserAccountsTable users={users} />
      </div>
    </main>
  );
}
