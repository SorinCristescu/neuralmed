import Link from "next/link";
import { notFound } from "next/navigation";

import { ageYears } from "@/lib/age";
import { and, asc, eq } from "drizzle-orm";

import { AllergyBanner } from "@/components/features/patients/AllergyBanner";
import { GuardianPanel } from "@/components/features/patients/GuardianPanel";
import { PatientEmailPanel } from "@/components/features/patients/PatientEmailPanel";
import { isMinorOn } from "@/features/patients/match";
import { DuplicateNotices, FlagDuplicateDialog } from "@/components/features/patients/DuplicatePanel";
import { listDuplicatesOf } from "@/features/patients/server/duplicates";
import { ConsentsCard } from "@/components/features/patients/ConsentDialog";
import { IdentityInsuranceSection, PatientAppointmentsPanel } from "@/components/features/patients/IdentityPanels";
import { PatientFormsCard } from "@/components/features/patients/PatientFormsCard";
import { SectionTitle, StatusPill } from "@/components/features/patients/record-ui";
import { patientFormsForContext } from "@/features/onboarding/server/patient-forms";
import { listAllergiesForPrescribing } from "@/features/patients/server/allergies";
import {
  CumulativeRecordPanel,
  MedicalRecordPanel,
  TreatmentsPanel,
} from "@/components/features/patients/ClinicalPanels";
import {
  getMedicalRecordForContext,
  getPatientIdentityForContext,
} from "@/features/patients/server/medical-record";
import { IssueDocumentDialog } from "@/components/features/documents/LazyIssueDocumentDialog";
import { NMButton } from "@/components/nm/button";
import { IssuedDocumentsPanel } from "@/components/features/documents/IssuedDocumentsPanel";
import { DeclarationReview } from "@/components/features/patients/DeclarationReview";
import { PatientTabs } from "@/components/features/patients/PatientTabs";
import { PhysicianNotesPanel } from "@/components/features/physician-notes/PhysicianNotesPanel";
import { listPhysicianNotesForContext } from "@/features/physician-notes/server/notes";
import { patientAccountsEnabled } from "@/features/portal/patient-accounts";
import { VisitSurface } from "@/components/features/scribe/VisitSurface";
import { LabResultsPanel } from "@/components/features/lab/LabResultsPanel";
import {
  listLabDocuments,
  listPatientLabResults,
} from "@/features/lab/server/actions";
import { listDocumentOptionsForContext } from "@/features/documents/server/issue-flow";
import { listIssuedDocumentsForContext } from "@/features/documents/server/issued";
import {
  listPendingProposals,
  listUnconfirmedDeclarations,
} from "@/features/patients/server/declarations-review";
import { getForeignSummaries } from "@/features/portability/server/actions";
import { StartVisitButton } from "@/components/features/scribe/StartVisitButton";
import {
  listCalendarDataForContext,
  listPatientAppointmentsForContext,
} from "@/features/schedule/server/appointments";
import { getPreVisitBrief } from "@/features/scribe/server/actions";
import {
  getPatient,
  listPublishedConsentTemplates,
} from "@/features/patients/server/actions";
import { canClinical, isPhysician } from "@/lib/auth/capabilities";
import { TeleconsultJournals } from "@/components/features/telemedicine/TeleconsultJournals";
import { telemedicineEnabled } from "@/features/telemedicine/eligibility";
import { listTeleconsultJournals } from "@/features/telemedicine/server/close";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices, visitTypes } from "@/lib/db/tier1/schema";
import { DoctorCallLoader } from "@/components/features/telemedicine/call/DoctorCallLoader";
import { CnasPatientCard } from "@/components/features/cnas/CnasPatientCard";
import { Hint } from "@/components/ui/hint";
import { formatAppTime } from "@/lib/datetime";

export const metadata = { title: "Fișă pacient" };

// Patient record shell (TASK-032, PRD § UI/UX — Patients): demographics,
// consents (the in-office flow lives here, FR-007), and the visit timeline.
// Notes/prescriptions render here once the scribe lands (TASK-040+).

// What each status means: the badge's hint.
const VISIT_STATUS_HINTS: Record<string, string> = {
  in_progress: "Consultația e în curs",
  ended: "Consultația s-a încheiat; urmează schița scribului",
  processing: "Scribul scrie schița notei",
  draft_ready: "Schița e gata de verificat și confirmat",
  confirmed: "Nota e confirmată de medic",
  manual: "Notă scrisă direct de medic, fără scrib",
};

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
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ visit?: string; manual?: string; teleconsult?: string }>;
}) {
  const [{ id }, { visit: selectedVisitId, manual, teleconsult }, ctx] = await Promise.all([
    params,
    searchParams,
    getPracticeContext(),
  ]);
  // Every member opens the record (spec #1, D18–D19). Recepția and an admin
  // without a clinical role get Datele de identitate, Programările and the
  // forms' status; every clinical read below stays behind clinicalView or
  // isPhysicianView, and each one is gated again on the server.
  const clinicalView = canClinical(ctx);

  const [result, templatesResult] = await Promise.all([
    getPatient({ id }),
    clinicalView ? listPublishedConsentTemplates() : Promise.resolve(null),
  ]);
  if (!result.ok) {
    // Unknown/unlinked patient → 404; anything else surfaces to error.tsx.
    if (result.error.code === "GONE" || result.error.code === "VALIDATION") {
      notFound();
    }
    throw new Error(result.error.message);
  }
  const { patient, consents, visits } = result.data;
  const templates = templatesResult?.ok ? templatesResult.data.templates : [];

  const isPhysicianView = isPhysician(ctx);
  // Best-effort — the record page must render even if the lab read fails.
  const labResults = isPhysicianView
    ? await listPatientLabResults({ patientId: id }).catch(() => null)
    : null;
  // Uploaded lab documents (0056) — same physician-only scope, best-effort.
  const labDocuments = isPhysicianView
    ? await listLabDocuments({ patientId: id }).catch(() => null)
    : null;
  // Cross-org summaries (W6) — dark until PORTABILITY_ENABLED.
  const foreign = isPhysicianView
    ? await getForeignSummaries({ patientId: id }).catch(() => null)
    : null;
  // Confirmed-notes history behind the Fișa medicală / Tratamente tabs. Same
  // physician-scoped source as the capture brief, just the whole history
  // rather than the last three. Best-effort: the record must still render.
  const history = isPhysicianView
    ? await getPreVisitBrief({ patientId: id, limit: 200 }).catch(() => null)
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

  // Posibil duplicat (spec #1, D14): every member sees it. Best-effort: the
  // record must render even if this read fails.
  const duplicates = (await listDuplicatesOf(ctx, patient.id).catch(() => [])).map((d) => ({
    id: d.id,
    reason: d.reason,
    flaggedByName: d.flaggedBy ? (physicianName.get(d.flaggedBy) ?? null) : null,
    createdAt: d.createdAt,
    other: d.other,
  }));
  const hasAudioConsent = consents.some(
    (c) => c.kind === "audio_recording" && !c.revokedAt,
  );

  // A consultation is offered only when the patient is actually due in today
  // — a record opened to read history should not invite a recording. A
  // cancelled or already-closed slot does not count as due.
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);
  const today = isPhysicianView
    ? await listCalendarDataForContext(ctx, {
        from: dayStart,
        to: dayEnd,
      }).catch(() => null)
    : null;
  const hasAppointmentToday =
    today?.ok === true &&
    today.appointments.some(
      (a) =>
        a.patientRef === patient.id &&
        // no_show included: a patient marked absent may still arrive late.
        (a.status === "booked" ||
          a.status === "confirmed" ||
          a.status === "no_show"),
    );

  // Panels are built here (server) and handed to the client tab shell, so the
  // clinical data never has to travel through a client component that would
  // not otherwise receive it.
  // What the patient was asked to fill in, per appointment (Pas 4).
  // Best-effort: the consents below must show even if this read fails.
  const formRows = await patientFormsForContext(ctx, patient.id).catch((err) => {
    console.error("[patient] forms read failed:", err instanceof Error ? err.message : err);
    return [];
  });
  const consentsPanel = (
    <div className="grid gap-8">
      <PatientFormsCard patientId={patient.id} rows={formRows} />
      {clinicalView && (
        <ConsentsCard
          patientId={patient.id}
          consents={consents}
          templates={templates}
        />
      )}
    </div>
  );

  // A viewer without a clinical role (Recepția, an admin without a role) gets
  // Datele de identitate (no exemption basis) and the appointments as tabs of
  // their own; the clinical roles see the record as before (D20).
  // Best-effort like the other reads: a failure drops the tab, never the page.
  const identityRead = clinicalView
    ? null
    : await getPatientIdentityForContext(ctx, patient.id).catch(() => null);
  const identityPanel = identityRead ? (
    <IdentityInsuranceSection {...identityRead} showExemption={false} />
  ) : null;
  const patientAppointments = clinicalView
    ? null
    : await listPatientAppointmentsForContext(ctx, patient.id).catch(() => null);
  const appointmentsPanel = patientAppointments ? (
    <PatientAppointmentsPanel appointments={patientAppointments} />
  ) : null;

  // Lab results (W2 + TASK-094): physician-only clinical content. A physician
  // whose lab read failed still gets the tab, with the panel's own empty
  // state — only a non-physician loses it entirely.
  const labsPanel =
    isPhysicianView && labResults?.ok ? (
      <LabResultsPanel
        patientId={patient.id}
        initialResults={labResults.results}
        initialDocuments={
          labDocuments?.ok ? labDocuments.documents : []
        }
      />
    ) : null;

  // W10-C2 — what the patient declared that nobody has acted on. Physician
  // only, and best-effort: an unread proposal is bad, a blank record is worse.
  // Proposals: the server lists each viewer what they decide (spec #1, D12)
  // — everything to the physician, Datele de identitate to everyone else.
  const [proposals, unconfirmed] = await Promise.all([
    listPendingProposals(ctx, patient.id).catch(() => []),
    isPhysicianView ? listUnconfirmedDeclarations(ctx, patient.id).catch(() => []) : Promise.resolve([]),
  ]);
  const identityProposals = isPhysicianView ? [] : proposals;

  // W7 — documents this practice ISSUED to the patient. Physician-only and
  // best-effort, like the lab read: the record must still render if it fails.
  const issuedDocuments = isPhysicianView
    ? await listIssuedDocumentsForContext(ctx, patient.id).catch(() => null)
    : null;
  // #92: the Note de la medic sit with the documents, for the Medic, and only
  // while the patient portal exists (that is where the patient reads them).
  const physicianNotes =
    isPhysicianView && patientAccountsEnabled()
      ? await listPhysicianNotesForContext(ctx, patient.id).catch(() => null)
      : null;
  const documentsPanel =
    isPhysicianView && (issuedDocuments || physicianNotes) ? (
      <div className="grid gap-8">
        {physicianNotes && <PhysicianNotesPanel patientId={patient.id} notes={physicianNotes} />}
        {issuedDocuments && <IssuedDocumentsPanel documents={issuedDocuments} />}
      </div>
    ) : null;

  // Allergies ride ABOVE the visit surface rather than inside the review pane,
  // so they are present during capture and during prescribing alike — §7 rule
  // 7 asks for "every prescribing action", and the medication confirm buttons
  // live on this same screen. Fetched server-side so the read is audited. The
  // Fișa medicală tab lists the same rows, so both surfaces always agree.
  const allergies = isPhysicianView
    ? await listAllergiesForPrescribing(ctx, patient.id)
    : [];

  // The cumulative record (identity, insurance, anamnesis, medication,
  // supplements) at the top of Fișa medicală. Best-effort like the other
  // physician reads: a failure leaves the visit timeline still rendering.
  const medicalRecord = isPhysicianView
    ? await getMedicalRecordForContext(ctx, patient.id).catch(() => null)
    : null;

  // Both read confirmed notes, which RLS scopes to the treating physician —
  // so like Analize they are omitted for everyone else rather than shown empty.
  const recordPanel = history?.ok ? (
    <div className="grid gap-6">
      {/* Patient-declared items lead the medical record: they are the only
          part of it waiting on the physician, and they reach prescribing
          unconfirmed in the meantime (§10.3). */}
      {(proposals.length > 0 || unconfirmed.length > 0) && (
        <section className="grid gap-2">
          <SectionTitle>De la pacient</SectionTitle>
          <DeclarationReview
            proposals={proposals}
            declarations={unconfirmed}
          />
        </section>
      )}
      {medicalRecord && (
        <CumulativeRecordPanel record={medicalRecord} allergies={allergies} />
      )}
      <section className="grid gap-2">
        <SectionTitle>Diagnostice pe consultații</SectionTitle>
        <MedicalRecordPanel brief={history.data} />
      </section>
    </div>
  ) : null;
  const treatmentsPanel = history?.ok ? (
    <TreatmentsPanel brief={history.data} />
  ) : null;

  // A consultation opens INSIDE this record (?visit=<id>) instead of on a page
  // of its own, so the patient's identity header and tabs stay on screen.
  // Only a visit belonging to this patient AND owned by the viewing physician
  // can be opened — the same rule that decides whether its row is a link, so a
  // hand-edited URL cannot reach someone else's consultation.
  const selectedVisit =
    selectedVisitId && isPhysicianView
      ? (visits.find(
          (v) => v.id === selectedVisitId && v.physicianId === ctx.memberId,
        ) ?? null)
      : null;
  const visitLabel = selectedVisit
    ? formatAppTime(selectedVisit.startedAt ?? selectedVisit.createdAt)
    : null;

  // History lists FINISHED consultations only: confirmed (signed off) and
  // manual (documented without the pipeline). Anything still in flight —
  // recording, processing, or a draft awaiting review — is work, not record,
  // and lives in the dashboard review queue until it lands.
  //
  // NOTE this filters the DISPLAY list only. `selectedVisit` above still
  // resolves against every visit, so ?visit=<id> keeps working for the
  // in-progress capture StartVisitButton navigates straight into.
  const historyVisits = visits.filter(
    (v) => v.status === "confirmed" || v.status === "manual",
  );
  // Teleconsultații journals (#256, HG 1133 art. 10): clinical staff, best-effort.
  const teleJournals =
    clinicalView && telemedicineEnabled()
      ? await listTeleconsultJournals(ctx, id).catch(() => [])
      : [];

  // P2 — CNAS insured status and referral lookup: physicians in a cabinet
  // with a CNAS contract. The card explains any missing setup itself.
  const cnasContracted = isPhysicianView
    ? ((
        await db1
          .select({ c: practices.cnasContracted })
          .from(practices)
          .where(eq(practices.id, ctx.practiceId))
          .limit(1)
      )[0]?.c ?? false)
    : false;

  // W7 — the catalogue for the issue dialog. Only fetched when a confirmed
  // visit is open, because that is the only state a document can be issued
  // from; a draft has no signed note to render.
  const documentOptions =
    selectedVisit && selectedVisit.status === "confirmed" && isPhysicianView
      ? await listDocumentOptionsForContext(ctx).catch(() => null)
      : null;

  const visitsPanel = !clinicalView ? null : selectedVisit ? (
    <div className="grid gap-6">
      <AllergyBanner allergies={allergies} />
      {/* Issuing sits ABOVE the visit surface, beside the allergy banner:
          both are things the physician acts on with the consultation open,
          and burying the action under a long review pane hides it. */}
      {documentOptions && (
        <div className="flex justify-end">
          <IssueDocumentDialog
            visitId={selectedVisit.id}
            options={documentOptions}
            trigger={
              <NMButton
                type="button"
                variant="ghost"
                size="sm"
                data-doc="buton-emite-document"
                hint="Alegeți documentul, completați-l și îl emiteți ca PDF"
              >
                Emite document
              </NMButton>
            }
          />
        </div>
      )}
      <VisitSurface
        visitId={selectedVisit.id}
        manual={manual === "1"}
        backHref={`/patients/${patient.id}`}
      />
    </div>
  ) : (
    <div className="grid gap-6">
      {cnasContracted && <CnasPatientCard patientId={patient.id} />}
      {/* Istoric extern cu consimțământ (W6): foreign summaries under a
          live patient grant — read-only, summaries only. */}
      {foreign?.ok && foreign.summaries.length > 0 && (
        <section className="grid gap-3 border border-border-muted bg-card p-6">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Istoric extern (cu consimțământul pacientului)
          </h2>
          <ul className="grid gap-2">
            {foreign.summaries.map((s, i) => (
              <li
                key={i}
                className="grid gap-0.5 border border-border-muted p-3"
              >
                <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  {s.grantorPracticeName} ·{" "}
                  {new Date(s.createdAt).toLocaleDateString("ro-RO")}
                </p>
                <p className="text-sm">{s.summary}</p>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-faint">
            Doar rezumate aprobate de medicul emitent; accesul este acordat și
            revocabil de pacient, iar fiecare citire este auditată.
          </p>
        </section>
      )}

      {/* No heading here — the tab label already names this panel. */}
      <section className="grid gap-2">
        <TeleconsultJournals entries={teleJournals} />
        {teleJournals.length > 0 && (
          <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Consultații</p>
        )}
        {historyVisits.length === 0 ? (
          <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
            Nicio consultație încheiată încă — apar aici după confirmare.
          </p>
        ) : (
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {historyVisits.map((v) => {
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
                  <StatusPill hint={VISIT_STATUS_HINTS[v.status]}>
                    {VISIT_STATUS_LABELS[v.status] ?? v.status}
                  </StatusPill>
                </>
              );
              // The visit surface is physician-scoped (getDraft checks
              // physician_id) — only the owning physician gets a link.
              const linked = isPhysicianView && v.physicianId === ctx.memberId;
              return (
                <li key={v.id} className="bg-card">
                  {linked ? (
                    <Hint text="Deschide consultația: nota, diagnosticele și documentele ei" align="start">
                      <Link
                        href={`/patients/${patient.id}?visit=${v.id}`}
                        className="flex items-center justify-between gap-4 p-4 transition-colors duration-150 hover:bg-surface-card"
                      >
                        {body}
                      </Link>
                    </Hint>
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
  );

  return (
    <div className="flex min-h-0 flex-1">
    <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
      <div className="grid gap-6 p-8">
        {/* Name and demographics share one row, so the identity check a
            clinician makes before a consultation is a single glance. The
            visit action lives on the tab row below, not here. */}
        <header className="flex min-w-0 flex-wrap items-center gap-x-8 gap-y-3">
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            {patient.fullName}
          </h1>
          <dl className="flex flex-wrap items-center gap-x-8 gap-y-3">
            <Field label="Telefon" value={patient.phone} />
            <Field label="Email" value={patient.email ?? (patient.noEmailReason ? "Fără email" : null)} />
            <Field
              label="Data nașterii"
              value={
                patient.dateOfBirth
                  ? formatAppTime(patient.dateOfBirth, "d MMM yyyy")
                  : null
              }
            />
            <Field
              label="Vârsta"
              value={
                ageYears(patient.dateOfBirth) !== null
                  ? `${ageYears(patient.dateOfBirth)} ani`
                  : null
              }
            />
            <Field label="CNP" value={patient.cnp} />
          </dl>
          <div className="ml-auto">
            <FlagDuplicateDialog patientId={patient.id} patientName={patient.fullName} />
          </div>
        </header>

        <DuplicateNotices notices={duplicates} patientId={patient.id} canMerge={clinicalView} />

        <GuardianPanel
          patientId={patient.id}
          guardian={patient.legalGuardian}
          minor={isMinorOn(patient.dateOfBirth)}
        />

        {/* «Fără email» with its reason, or «Lipsește emailul» (#75). The
            Aparținător's own email (0121) is where emails about a child go. */}
        <PatientEmailPanel
          patientId={patient.id}
          email={patient.email ?? patient.legalGuardian?.email ?? null}
          noEmailReason={patient.noEmailReason}
        />

        {!patient.phone && (
          // «Fără telefon» (spec #1, D9): nothing reaches this patient by
          // message — reminders, forms links and results go nowhere.
          <p role="status" className="border border-warning bg-warning-soft p-3 text-sm">
            Pacientul nu are telefon: nu primește mementouri, linkuri de formulare sau mesaje.
          </p>
        )}

        {identityProposals.length > 0 && (
          <section className="grid gap-2" data-doc="propuneri-identitate">
            <SectionTitle>De la pacient</SectionTitle>
            <DeclarationReview proposals={identityProposals} declarations={[]} />
          </section>
        )}

        <PatientTabs
          patientName={patient.fullName}
          visitLabel={visitLabel}
          action={
            // Hidden while a capture is open: a second "start" from the
            // capture screen would open a parallel visit for the same patient.
            isPhysicianView &&
            hasAppointmentToday &&
            selectedVisit?.status !== "in_progress" ? (
              <StartVisitButton
                patientId={patient.id}
                visitTypes={visitTypeRows}
                hasAudioConsent={hasAudioConsent}
              />
            ) : null
          }
          consents={consentsPanel}
          identity={identityPanel}
          appointments={appointmentsPanel}
          record={recordPanel}
          treatments={treatmentsPanel}
          labs={labsPanel}
          visits={visitsPanel}
          documents={documentsPanel}
        />
      </div>
    </main>
    {/* A Teleconsultație (#253): the call beside the Fișa, for its doctor. */}
    {teleconsult && isPhysicianView && UUID_RE.test(teleconsult) && (
      <DoctorCallLoader appointmentId={teleconsult} patientName={patient.fullName} />
    )}
    </div>
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
