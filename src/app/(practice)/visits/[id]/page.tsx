import Link from "next/link";
import { notFound } from "next/navigation";

import dynamic from "next/dynamic";

import type { FormSchema } from "@/features/forms/schema";
import { BriefPanel } from "@/components/features/scribe/BriefPanel";
import { ReferralPanel } from "@/components/features/documents/ReferralPanel";
import { listReferrals } from "@/features/documents/server/actions";
import { PreVisitPanel } from "@/components/features/scribe/PreVisitPanel";
import { ProcessingRecovery } from "@/components/features/scribe/ProcessingRecovery";

// Performance budget (TASK-080): capture, review, and manual are mutually
// exclusive visit states — dynamic() gives each its own chunk so e.g. the
// capture surface never downloads the review pane (medicine combobox, ICD
// search, transcript viewer) it cannot render.
const CaptureView = dynamic(() =>
  import("@/components/features/scribe/CaptureView").then((m) => m.CaptureView),
);
const ManualNote = dynamic(() =>
  import("@/components/features/scribe/ManualNote").then((m) => m.ManualNote),
);
const ReviewView = dynamic(() =>
  import("@/components/features/scribe/ReviewView").then((m) => m.ReviewView),
);
import {
  getDraft,
  getManualForm,
  getPreVisitBrief,
  getRecordingState,
  getReview,
} from "@/features/scribe/server/actions";

export const metadata = { title: "Consultație" };

// Visit surface (TASK-034 capture + TASK-040 review + TASK-044 manual, PRD §
// UI/UX Visit — Capture & Review): capture mode while in_progress, pipeline
// status while processing, two-pane per-field review once the draft exists,
// and a manual-note escape hatch (?manual=1) reachable from ANY state (FR-015).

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

export default async function VisitPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ manual?: string }>;
}) {
  const { id } = await params;
  const { manual } = await searchParams;
  const result = await getDraft({ visitId: id });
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
  const { visit, draft, intake } = result.data;
  const patientName = visit.patientName;

  // Manual escape hatch (FR-015): a visit already documented manually, or an
  // explicit ?manual=1 from any state — EXCEPT when a draft/note already
  // exists (draft_ready has a draft to review; confirmed has a note to show),
  // where review must win so ?manual=1 can't route a structured note through
  // the plain-text manual view.
  const hasDraftOrNote =
    visit.status === "draft_ready" || visit.status === "confirmed";
  const manualMode =
    visit.status === "manual" || (manual === "1" && !hasDraftOrNote);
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
  if (visit.status === "in_progress" && !manualMode) {
    const rec = await getRecordingState({ visitId: visit.id });
    if (!rec.ok) throw new Error(rec.error.message);
    uploadedCount = rec.data.uploadedCount;
    // Best-effort — a brief failure must never block capture.
    brief = await getPreVisitBrief({ patientId: visit.patientId }).catch(
      () => null,
    );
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

  const wide = review?.ok ?? false;

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className={`grid gap-8 p-8 ${wide ? "max-w-6xl" : "max-w-3xl"}`}>
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Consultație
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            <Link
              href={`/patients/${visit.patientId}`}
              className="hover:underline"
            >
              {patientName}
            </Link>
          </h1>
        </header>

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
                  Completați nota direct, fără AI. Se salvează în fișa
                  pacientului; dacă sunteți offline, se sincronizează automat la
                  reconectare.
                </p>
              </div>
              <ManualNote visitId={visit.id} schema={manualForm.data.schema} />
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
            {visit.status === "in_progress" && intake && (
              <PreVisitPanel schema={intake.schema} values={intake.values} />
            )}

            {visit.status === "in_progress" && (
              <CaptureView
                visitId={visit.id}
                patientName={patientName}
                uploadedCount={uploadedCount}
              />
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
                    <Link
                      href="/dashboard"
                      className="underline underline-offset-4"
                    >
                      coada de revizuire
                    </Link>
                    . Sau{" "}
                    <Link
                      href={`/visits/${visit.id}?manual=1`}
                      className="underline underline-offset-4"
                    >
                      documentați manual
                    </Link>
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
                    <p className="mt-2 text-muted-foreground">
                      Până atunci, vizita poate fi consultată din{" "}
                      <Link
                        href={`/patients/${visit.patientId}`}
                        className="underline underline-offset-4"
                      >
                        fișa pacientului
                      </Link>
                      .
                    </p>
                  </StatusPanel>
                )}
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
