import { DeclarationsView } from "@/components/features/portal/DeclarationsView";
import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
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
  const screen = { title: "Declarațiile mele", section: { label: "Profil", href: "/portal/profil" }, back: { label: "Profil", href: "/portal/profil" } };
  if (!ctx) {
    return (
      <PortalScreen {...screen}>
        <p className="text-sm text-muted-foreground">Reconectați-vă pentru a vedea declarațiile dumneavoastră.</p>
      </PortalScreen>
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
    <PortalScreen {...screen} subtitle="Ce ați spus medicului despre alergii, medicație și suplimente. Medicul confirmă fiecare declarație înainte să intre în dosar.">
      <DeclarationsView practices={practices} declarations={declarations} />
    </PortalScreen>
  );
}
