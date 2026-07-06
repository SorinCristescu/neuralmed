import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";

import { ConsentsCard } from "@/components/features/patients/ConsentDialog";
import {
  getPatient,
  listPublishedConsentTemplates,
} from "@/features/patients/server/actions";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";
import { formatAppTime } from "@/lib/datetime";

export const metadata = { title: "Fișă pacient" };

// Patient record shell (TASK-032, PRD § UI/UX — Patients): demographics,
// consents (the in-office flow lives here, FR-007), and the visit timeline.
// Notes/prescriptions render here once the scribe lands (TASK-040+).

const VISIT_STATUS_LABELS: Record<string, string> = {
  in_progress: "În desfășurare",
  ended: "Încheiată",
  processing: "În procesare",
  draft_ready: "Schiță gata",
  confirmed: "Confirmată",
  manual: "Manuală",
};

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
        {label}
      </dt>
      <dd className="truncate font-mono text-sm text-foreground">
        {value ?? "—"}
      </dd>
    </div>
  );
}

export default async function PatientPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, ctx] = await Promise.all([params, getPracticeContext()]);
  if (ctx.memberRole === "admin") notFound();

  const [result, templatesResult] = await Promise.all([
    getPatient({ id }),
    listPublishedConsentTemplates(),
  ]);
  if (!result.ok) {
    // Unknown/unlinked patient → 404; anything else surfaces to error.tsx.
    if (result.error.code === "GONE" || result.error.code === "VALIDATION") {
      notFound();
    }
    throw new Error(result.error.message);
  }
  const { patient, consents, visits } = result.data;
  const templates = templatesResult.ok ? templatesResult.data.templates : [];

  const physicianRows = await db1
    .select({ id: members.id, name: members.displayName })
    .from(members)
    .where(eq(members.practiceId, ctx.practiceId));
  const physicianName = new Map(physicianRows.map((m) => [m.id, m.name]));

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-8 p-8">
        <header className="grid gap-4">
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            {patient.fullName}
          </h1>
          <dl className="grid grid-cols-2 gap-4 border border-border-muted bg-card p-4 sm:grid-cols-4">
            <Field label="Telefon" value={patient.phone} />
            <Field label="Email" value={patient.email} />
            <Field
              label="Data nașterii"
              value={
                patient.dateOfBirth
                  ? formatAppTime(patient.dateOfBirth, "d MMM yyyy")
                  : null
              }
            />
            <Field label="CNP" value={patient.cnp} />
          </dl>
        </header>

        <ConsentsCard
          patientId={patient.id}
          consents={consents}
          templates={templates}
        />

        <section className="grid gap-2">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Istoric vizite
          </h2>
          {visits.length === 0 ? (
            <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
              Nicio vizită încă — prima consultație apare aici.
            </p>
          ) : (
            <ul className="grid gap-px border border-border-muted bg-border-muted">
              {visits.map((v) => (
                <li
                  key={v.id}
                  className="flex items-center justify-between gap-4 bg-card p-4"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-sm text-foreground">
                      {formatAppTime(v.startedAt ?? v.createdAt)}
                    </span>
                    <span className="block font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                      {physicianName.get(v.physicianId) ?? "Medic"}
                    </span>
                  </span>
                  <span className="inline-block shrink-0 bg-surface-card px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
                    {VISIT_STATUS_LABELS[v.status] ?? v.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
