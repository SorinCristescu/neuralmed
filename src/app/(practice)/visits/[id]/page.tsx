import Link from "next/link";
import { notFound } from "next/navigation";

import { CaptureView } from "@/components/features/scribe/CaptureView";
import { getDraft, getRecordingState } from "@/features/scribe/server/actions";

export const metadata = { title: "Consultație" };

// Visit surface (TASK-034, PRD § UI/UX Visit — Capture & Review). Capture
// mode ships here; the per-field review panes replace the processing/draft
// placeholders with TASK-040 once the pipeline (TASK-039) produces drafts.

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

export default async function VisitPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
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
  const { visit } = result.data;
  const patientName = visit.patientName;

  // Capture mode shows the server's ledger in the resume banner. (The
  // chunk-index seed is NOT taken from here — CaptureView re-fetches the
  // ledger at recording start, since this value goes stale the moment
  // another device uploads.) A failure must surface via error.tsx.
  let uploadedCount = 0;
  if (visit.status === "in_progress") {
    const rec = await getRecordingState({ visitId: visit.id });
    if (!rec.ok) throw new Error(rec.error.message);
    uploadedCount = rec.data.uploadedCount;
  }

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-8 p-8">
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
              <p className="text-sm text-foreground">{visit.processingError}</p>
              <p className="text-sm text-muted-foreground">
                Înregistrarea audio este păstrată — nimic nu s-a pierdut.
                Documentați vizita manual; reprocesarea automată sosește
                într-o versiune viitoare.
              </p>
            </section>
          ) : (
            <StatusPanel title="Se procesează">
              <p>
                Înregistrarea trece prin transcriere și extragere — schița
                notei apare de regulă în aproximativ două minute, în{" "}
                <Link href="/dashboard" className="underline underline-offset-4">
                  coada de revizuire
                </Link>
                .
              </p>
            </StatusPanel>
          ))}

        {(visit.status === "draft_ready" ||
          visit.status === "confirmed" ||
          visit.status === "manual") && (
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
            <StatusPanel title="Revizuire">
              <p>
                Revizuirea per câmp a schiței sosește în curând — până atunci
                vizita poate fi consultată din{" "}
                <Link
                  href={`/patients/${visit.patientId}`}
                  className="underline underline-offset-4"
                >
                  fișa pacientului
                </Link>
                .
              </p>
            </StatusPanel>
          </>
        )}
      </div>
    </main>
  );
}
