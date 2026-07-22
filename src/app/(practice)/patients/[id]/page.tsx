import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";

import { ConsentsCard } from "@/components/features/patients/ConsentDialog";
import { LabResultsPanel } from "@/components/features/lab/LabResultsPanel";
import { listPatientLabResults } from "@/features/lab/server/actions";
import { getForeignSummaries } from "@/features/portability/server/actions";
import { StartVisitButton } from "@/components/features/scribe/StartVisitButton";
import {
  getPatient,
  listPublishedConsentTemplates,
} from "@/features/patients/server/actions";
import { canClinical, isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members, visitTypes } from "@/lib/db/tier1/schema";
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
  if (!canClinical(ctx)) notFound();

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

  const isPhysicianView = isPhysician(ctx);
  // Best-effort — the record page must render even if the lab read fails.
  const labResults = isPhysicianView
    ? await listPatientLabResults({ patientId: id }).catch(() => null)
    : null;
  // Cross-org summaries (W6) — dark until PORTABILITY_ENABLED.
  const foreign = isPhysicianView
    ? await getForeignSummaries({ patientId: id }).catch(() => null)
    : null;
  const [physicianRows, visitTypeRows] = await Promise.all([
    db1
      .select({ id: members.id, name: members.displayName })
      .from(members)
      .where(eq(members.practiceId, ctx.practiceId)),
    isPhysicianView
      ? db1
          .select({
            id: visitTypes.id,
            name: visitTypes.name,
            durationMin: visitTypes.durationMin,
          })
          .from(visitTypes)
          .where(
            and(
              eq(visitTypes.practiceId, ctx.practiceId),
              eq(visitTypes.active, true),
            ),
          )
          .orderBy(asc(visitTypes.name))
      : Promise.resolve([]),
  ]);
  const physicianName = new Map(physicianRows.map((m) => [m.id, m.name]));
  const hasAudioConsent = consents.some(
    (c) => c.kind === "audio_recording" && !c.revokedAt,
  );

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-8 p-8">
        <header className="grid gap-4">
          <div className="flex items-start justify-between gap-4">
            <h1 className="font-sans text-2xl font-bold tracking-tight">
              {patient.fullName}
            </h1>
            {isPhysicianView && (
              <StartVisitButton
                patientId={patient.id}
                visitTypes={visitTypeRows}
                hasAudioConsent={hasAudioConsent}
              />
            )}
          </div>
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

        {/* Lab results (W2 + TASK-094): physician-only clinical content. */}
        {isPhysicianView && labResults?.ok && (
          <LabResultsPanel
            patientId={patient.id}
            initialResults={labResults.results}
          />
        )}

        {/* Istoric extern cu consimțământ (W6): foreign summaries under a
            live patient grant — read-only, summaries only. */}
        {foreign?.ok && foreign.summaries.length > 0 && (
          <section className="grid gap-3 border border-border-muted bg-card p-6">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
              Istoric extern (cu consimțământul pacientului)
            </h2>
            <ul className="grid gap-2">
              {foreign.summaries.map((s, i) => (
                <li key={i} className="grid gap-0.5 border border-border-muted p-3">
                  <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                    {s.grantorPracticeName} ·{" "}
                    {new Date(s.createdAt).toLocaleDateString("ro-RO")}
                  </p>
                  <p className="text-sm">{s.summary}</p>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-faint">
              Doar rezumate aprobate de medicul emitent; accesul este acordat
              și revocabil de pacient, iar fiecare citire este auditată.
            </p>
          </section>
        )}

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
              {visits.map((v) => {
                const body = (
                  <>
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
                  </>
                );
                // The visit surface is physician-scoped (getDraft checks
                // physician_id) — only the owning physician gets a link.
                const linked = isPhysicianView && v.physicianId === ctx.memberId;
                return (
                  <li key={v.id} className="bg-card">
                    {linked ? (
                      <Link
                        href={`/visits/${v.id}`}
                        className="flex items-center justify-between gap-4 p-4 transition-colors duration-150 hover:bg-surface-card"
                      >
                        {body}
                      </Link>
                    ) : (
                      <div className="flex items-center justify-between gap-4 p-4">
                        {body}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
