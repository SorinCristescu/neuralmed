import { PatientsView, type PatientsFilter } from "@/components/features/patients/PatientsView";
import { listPatients } from "@/features/patients/server/actions";
import { canClinical, canManage, NO_ROLE_YET } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

export const metadata = { title: "Pacienți" };

// Patients list (TASK-032). Every working member sees it and creates
// patients (spec #1, D18).
// RLS additionally scopes rows to patients linked to this practice.
export default async function PatientsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; dup?: string; email?: string; mei?: string }>;
}) {
  const [{ q, page, dup, email, mei }, ctx] = await Promise.all([searchParams, getPracticeContext()]);
  // «Posibile duplicate» (spec #1, D14): only the patients with an open flag.
  // «Lipsește emailul» (#75): those with no email and no «Fără email» mark.
  const filter: PatientsFilter = dup === "1" ? "duplicates" : email === "lipsa" ? "missing-email" : "all";
  // «Pacienții mei» (#130): a Medic narrows the list to their own patients, on
  // top of the search and the filter above. Recepția and Asistenții work with
  // the whole cabinet, so they have no such button.
  const physician = ctx.clinicalRole === "physician";
  const mine = physician && mei === "1";

  // A page number outside 1..∞ (hand-edited URL) falls back to the first page
  // rather than erroring — the list is a browse surface, not a form.
  const pageNumber = Math.max(1, Number(page) || 1);
  const result = await listPatients({
    q: q || undefined,
    page: pageNumber,
    duplicates: filter === "duplicates",
    missingEmail: filter === "missing-email",
    mine,
  });
  // A member not yet given a role has no patient register (spec #1, D18).
  if (!result.ok && result.error.code === "FORBIDDEN") {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-8">
        <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          {NO_ROLE_YET} Cereți administratorului un rol.
        </p>
      </main>
    );
  }
  // A failure must not masquerade as the empty state — error.tsx shows the
  // retry banner (PRD § UI/UX Patients states).
  if (!result.ok) throw new Error(result.error.message);

  return (
    // The list owns its own scrolling (sticky toolbar + sticky table header),
    // so this column must NOT scroll — otherwise the page scrolls the whole
    // table out from under them.
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col p-8">
        <PatientsView
          patients={result.data.patients}
          q={q ?? ""}
          filter={filter}
          mine={mine}
          showMine={physician}
          showMergeLog={canClinical(ctx) || canManage(ctx)}
          page={result.data.page}
          pageSize={result.data.pageSize}
          total={result.data.total}
        />
      </div>
    </main>
  );
}
