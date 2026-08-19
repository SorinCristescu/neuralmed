import { DeclarationsView } from "@/components/features/portal/DeclarationsView";
import { portalContextFromClerk } from "@/features/portal/server/actions";
import { listMyDeclarations } from "@/features/portal/server/my-record";
import { listPortalPractices } from "@/features/portal/server/practices";

export const metadata = { title: "Declarațiile mele" };

// The patient's declarations (W10 UI, plan phase C, spec §10.2).
//
// Server component: the context is resolved here from the verified Clerk
// session and the reads happen under it, so the client component receives only
// what it renders — never a context it could tamper with.

export default async function DeclarationsPage() {
  const ctx = await portalContextFromClerk();
  if (!ctx) {
    return (
      <div className="grid max-w-md gap-2 border border-border-muted bg-card p-8 text-center">
        <h1 className="font-sans text-lg font-bold">Declarațiile mele</h1>
        <p className="text-sm text-muted-foreground">
          Reconectați-vă pentru a vedea declarațiile dumneavoastră.
        </p>
      </div>
    );
  }

  // Both reads are best-effort in the same sense as the practice record's
  // panels: a failure must not blank the page a patient came to use.
  const [practices, declarations] = await Promise.all([
    listPortalPractices(ctx).catch(() => []),
    listMyDeclarations(ctx).catch(() => ({
      allergies: [],
      medication: [],
      supplements: [],
      history: [],
    })),
  ]);

  return (
    <div className="grid gap-6">
      <header className="grid gap-1">
        <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
          Portal pacient
        </p>
        <h1 className="font-sans text-2xl font-bold tracking-tight">
          Declarațiile mele
        </h1>
        <p className="text-sm text-muted-foreground">
          Ce ați spus medicului despre alergii, medicație și suplimente.
          Medicul confirmă fiecare declarație înainte să intre în dosar.
        </p>
      </header>

      <DeclarationsView practices={practices} declarations={declarations} />
    </div>
  );
}
