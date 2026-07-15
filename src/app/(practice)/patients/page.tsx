import { PatientsView } from "@/components/features/patients/PatientsView";
import { listPatients } from "@/features/patients/server/actions";
import { canClinical } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

export const metadata = { title: "Pacienți" };

// Patients list (TASK-032). Physicians and assistants (FR-007 consent flow
// is explicitly both); admins have no clinical surface. RLS additionally
// scopes rows to patients linked to this practice.
export default async function PatientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const [{ q }, ctx] = await Promise.all([searchParams, getPracticeContext()]);

  if (!canClinical(ctx)) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-8">
        <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Rolul de administrator nu are acces la datele pacienților.
        </p>
      </main>
    );
  }

  const result = await listPatients({ q: q || undefined });
  // A failure must not masquerade as the empty state — error.tsx shows the
  // retry banner (PRD § UI/UX Patients states).
  if (!result.ok) throw new Error(result.error.message);
  const patients = result.data.patients;
  const hasMore = result.data.nextCursor != null;

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="p-8">
        <PatientsView patients={patients} q={q ?? ""} hasMore={hasMore} />
      </div>
    </main>
  );
}
