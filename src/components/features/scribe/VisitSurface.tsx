import Link from "next/link";
import { notFound } from "next/navigation";

import type { FormSchema } from "@/features/forms/schema";
import { BriefPanel } from "@/components/features/scribe/BriefPanel";
import { ReferralPanel } from "@/components/features/documents/ReferralPanel";
import { listReferrals } from "@/features/documents/server/actions";
import { PreVisitPanel } from "@/components/features/scribe/PreVisitPanel";
import { DiscardManualVisit } from "@/components/features/scribe/DiscardManualVisit";
import { ProcessingRecovery } from "@/components/features/scribe/ProcessingRecovery";
import { CaptureView, ManualNote, ReviewView, VisitMedicationPicks } from "@/components/features/scribe/visit-views";
import { Hint } from "@/components/ui/hint";
import {
  getDraft,
  getManualForm,
  getPreVisitBrief,
  getRecordingState,
  getReview,
  listVisitPicks,
} from "@/features/scribe/server/actions";

// Performance budget (TASK-080): capture, review, and manual are mutually
// exclusive visit states — each has its own client chunk (visit-views.tsx), so
// e.g. the capture surface never downloads the review pane (medicine
// combobox, ICD search, transcript viewer) it cannot render.

// The visit surface (TASK-034 capture + TASK-040 review + TASK-044 manual,
// PRD § UI/UX Visit — Capture & Review): capture mode while in_progress,
// pipeline status while processing, two-pane per-field review once the draft
// exists, and a manual-note escape hatch (?manual=1) reachable from ANY state
// (FR-015).
//
// It renders INSIDE the patient record's "Istoric vizite" tab, so it owns no
// page chrome of its own — the patient's identity header and tabs stay put
// while a consultation is open, which is the whole point of keeping the
// clinician on one screen.

function StatusPanel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-2 border border-border-muted bg-card p-8">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        {title}
      </h2>
      <div className="text-sm text-foreground">{children}</div>
    </section>
  );
}

function formatManualValue(value: unknown): string {
  if (value === true) return "Da";
  if (value === false) return "Nu";
  if (Array.isArray(value)) return value.map(formatManualValue).join(", ");
  // Never let an object stringify to "[object Object]".
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  return String(value ?? "");
}

// Read-only view of a saved manual note (no draft/transcript to review).
function ManualNoteView({
  schema,
  fields,
}: {
  schema: FormSchema;
  fields: Record<string, unknown>;
}) {
  const filled = schema.fields.filter(
    (f) => f.type !== "section" && fields[f.key] !== undefined,
  );
  return (
    <section className="grid gap-4 border border-border-muted bg-card p-8">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        Notă manuală
      </h2>
      {filled.length === 0 ? (
        <p className="text-sm text-faint">— nicio valoare —</p>
      ) : (
        <dl className="grid gap-3">
          {filled.map((f) => (
            <div key={f.key} className="grid gap-0.5">
              <dt className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                {f.label}
              </dt>
              <dd className="whitespace-pre-wrap text-sm text-foreground">
                {formatManualValue(fields[f.key])}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export async function VisitSurface({
  visitId,
  manual,
  backHref,
}: {
  visitId: string;
  manual: boolean;
  // Where "înapoi la istoric" returns to — the same patient record with no
  // visit selected.
  backHref: string;
}) {
  const result = await getDraft({ visitId });
  if (!result.ok) {
    // Unknown visit, someone else's visit, or a non-physician caller.
    if (
      result.error.code === "GONE" ||
      result.error.code === "VALIDATION" ||
      result.error.code === "FORBIDDEN"
    ) {
      notFound();
    }
    throw new Error(result.error.message);
  }
  const { visit, draft, intakes } = result.data;
  const patientName = visit.patientName;

  // Manual escape hatch (FR-015): a visit already documented manually, or an
  // explicit ?manual=1 from any state — EXCEPT when a draft/note already
  // exists (draft_ready has a draft to review; confirmed has a note to show),
  // where review must win so ?manual=1 can't route a structured note through
  // the plain-text manual view.
  const hasDraftOrNote =
    visit.status === "draft_ready" || visit.status === "confirmed";
  // An open visit with no recording row is a manual consultation ("Consultație
  // fără înregistrare") — it always opens on the manual form. An open visit
  // that IS recording never does: switching goes through the capture screen,
  // which deletes the audio first, so ?manual=1 cannot strand a recording.
  const openManual = visit.status === "in_progress" && !visit.hasRecording;
  const recordingOpen = visit.status === "in_progress" && visit.hasRecording;
  // An aborted capture was discarded on purpose — never a manual note target.
  const manualMode =
    visit.status === "manual" ||
    openManual ||
    (manual && !hasDraftOrNote && !recordingOpen && visit.status !== "aborted");
  const manualForm = manualMode
    ? await getManualForm({ visitId: visit.id })
    : null;

  // Capture mode shows the server's ledger in the resume banner. (The
  // chunk-index seed is NOT taken from here — CaptureView re-fetches the
  // ledger at recording start, since this value goes stale the moment
  // another device uploads.) A failure must surface via error.tsx. Skip it in
  // manual mode — CaptureView never mounts, so the audited read is wasted.
  let uploadedCount = 0;
  let brief: Awaited<ReturnType<typeof getPreVisitBrief>> | null = null;
  // Medicines picked while recording (7.13 b): they survive a reload.
  let picks: Awaited<ReturnType<typeof listVisitPicks>> | null = null;
  if (visit.status === "in_progress" && !manualMode) {
    const rec = await getRecordingState({ visitId: visit.id });
    if (!rec.ok) throw new Error(rec.error.message);
    uploadedCount = rec.data.uploadedCount;
    // Best-effort — a brief failure must never block capture.
    brief = await getPreVisitBrief({ patientId: visit.patientId }).catch(
      () => null,
    );
    if (recordingOpen) picks = await listVisitPicks({ visitId: visit.id }).catch(() => null);
  }

  // Referral letters live on the CONFIRMED visit (TASK-088).
  const referrals =
    visit.status === "confirmed" && !manualMode
      ? await listReferrals({ visitId: visit.id }).catch(() => null)
      : null;

  // Review mode needs the schema + redacted transcript alongside the draft.
  const review =
    !manualMode &&
    draft &&
    (visit.status === "draft_ready" || visit.status === "confirmed")
      ? await getReview({ visitId: visit.id })
      : null;

  // The patient's questionnaires (plan Pas 5): open while recording, so the
  // physician reads them first; folded under review, processing and the
  // manual note, one click away.
  const preVisit = intakes.map((q) => (
    <PreVisitPanel
      key={`${q.title}-${q.submittedAt}`}
      title={q.title}
      submittedAt={q.submittedAt}
      schema={q.schema}
      values={q.values}
      codeLabels={q.codeLabels}
      folded={visit.status !== "in_progress" || manualMode}
    />
  ));

  return (
    <div className="grid gap-6">
      <Hint text="Închideți consultația și reveniți la lista vizitelor" side="right">
        <Link
          href={backHref}
          className="justify-self-start font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground underline-offset-4 hover:underline"
        >
          ← Înapoi la istoric
        </Link>
      </Hint>

      {manualMode && preVisit}
      {manualMode ? (
        !manualForm?.ok ? (
          <StatusPanel title="Notă manuală">
            <p>
              {manualForm
                ? manualForm.error.message
                : "Formularul nu este disponibil."}
            </p>
          </StatusPanel>
        ) : manualForm.data.note ? (
          <ManualNoteView
            schema={manualForm.data.schema}
            fields={manualForm.data.note.fields}
          />
        ) : (
          <section className="grid gap-3">
            <div className="grid gap-1">
              <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Notă manuală
              </h2>
              <p className="text-sm text-muted-foreground">
                Completați nota direct, fără înregistrare și fără AI. La
                salvare, consultația se încheie și nota intră în fișa
                pacientului; dacă sunteți offline, se sincronizează automat la
                reconectare.
              </p>
            </div>
            <ManualNote visitId={visit.id} schema={manualForm.data.schema} />
            {openManual && (
              <DiscardManualVisit visitId={visit.id} backHref={backHref} />
            )}
          </section>
        )
      ) : (
        <>
          {/* Pre-visit brief (TASK-089) + intake (TASK-057): above the
              capture view, so the physician reads history + answers before
              starting the recording. */}
          {visit.status === "in_progress" && brief?.ok && (
            <BriefPanel brief={brief.data} />
          )}
          {visit.status !== "aborted" && preVisit}

          {visit.status === "aborted" && (
            <StatusPanel title="Consultație anulată">
              <p>
                Captura a fost anulată de medic — înregistrarea a fost ștearsă
                și nu s-a trimis nimic pentru transcriere. Porniți o consultație
                nouă din fișa pacientului.
              </p>
            </StatusPanel>
          )}

          {visit.status === "in_progress" && (
            <CaptureView
              visitId={visit.id}
              patientName={patientName}
              uploadedCount={uploadedCount}
              backHref={backHref}
            />
          )}
          {recordingOpen && picks?.ok && (
            <VisitMedicationPicks visitId={visit.id} initialPicks={picks.data.picks} />
          )}

          {(visit.status === "ended" || visit.status === "processing") &&
            (visit.processingError ? (
              <section className="grid gap-2 border border-warning bg-warning/10 p-8">
                <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-warning">
                  Procesarea a întâmpinat o problemă
                </h2>
                <p className="text-sm text-foreground">
                  {visit.processingError}
                </p>
                <p className="text-sm text-muted-foreground">
                  Înregistrarea audio este păstrată — nimic nu s-a pierdut.
                  Reîncercați procesarea, ascultați înregistrarea sau
                  documentați vizita manual.
                </p>
                <ProcessingRecovery visitId={visit.id} />
              </section>
            ) : (
              <StatusPanel title="Se procesează">
                <p>
                  Înregistrarea trece prin transcriere și extragere — schița
                  notei apare de regulă în aproximativ două minute, în{" "}
                  <Hint text="Pe Azi, lista schițelor de verificat">
                    <Link
                      href="/dashboard"
                      className="underline underline-offset-4"
                    >
                      coada de revizuire
                    </Link>
                  </Hint>
                  . Sau{" "}
                  <Hint text="Scrieți nota direct, fără să așteptați schița">
                    <Link
                      href={`${backHref}?visit=${visit.id}&manual=1`}
                      className="underline underline-offset-4"
                    >
                      documentați manual
                    </Link>
                  </Hint>
                  .
                </p>
              </StatusPanel>
            ))}

          {(visit.status === "draft_ready" || visit.status === "confirmed") && (
            <>
              {/* Degraded draft (extraction failed → empty fields): the
                  pipeline leaves the explanation on the visit. */}
              {visit.processingError && (
                <section className="border border-warning bg-warning/10 p-4">
                  <p className="font-mono text-xs uppercase tracking-[0.04em] text-warning">
                    Schiță incompletă
                  </p>
                  <p className="mt-1 text-sm text-foreground">
                    {visit.processingError}
                  </p>
                </section>
              )}
              {visit.status === "confirmed" && referrals?.ok && (
                <ReferralPanel
                  visitId={visit.id}
                  existing={referrals.data.referrals.map((r) => ({
                    id: r.id,
                    recipient: r.recipient,
                    status: r.status,
                  }))}
                />
              )}
              {review?.ok ? (
                <ReviewView
                  visitId={visit.id}
                  schema={review.data.schema}
                  initialFields={review.data.draft.fields}
                  redactedText={review.data.redactedText}
                  readOnly={visit.status === "confirmed"}
                />
              ) : (
                <StatusPanel title="Revizuire">
                  <p>
                    {review && !review.ok
                      ? review.error.message
                      : "Schița nu este încă disponibilă."}
                  </p>
                </StatusPanel>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
