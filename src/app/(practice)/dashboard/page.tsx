import { auth, currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { ReviewQueue } from "@/components/features/dashboard/ReviewQueue";
import { TodayAppointments } from "@/components/features/dashboard/TodayAppointments";
import { FeedbackCard } from "@/components/features/feedback/FeedbackCard";
import { getPendingFeedbackMilestone } from "@/features/feedback/server/actions";
import { ReadinessPanel } from "@/components/features/onboarding/ReadinessPanel";
import { readinessForAppointments } from "@/features/onboarding/server/assign";
import { listCalendarDataForContext } from "@/features/schedule/server/appointments";
import { getReviewQueue } from "@/features/scribe/server/actions";
import {
  canOpen,
  homeFor,
  isPhysician as isPhysicianCtx,
} from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { isDemo } from "@/lib/demo/mode";
import { demoAppUrl, isDemoProspect } from "@/lib/demo/access";

import { OrgOnboarding } from "./org-onboarding";

export const metadata = { title: "Azi" };

// Physician home (TASK-043, PRD § Dashboard / Review Queue): the left column
// is the day's work in the order it happens — today's appointments, then the
// oldest-first draft review queue (the magic-moment list), then the front
// desk's outstanding paperwork. The right rail carries what is asked OF the
// user (the feedback prompt) and collapses when there is nothing to ask.
// Non-physicians get an empty clinical queue (the action returns no clinical
// content for them) in place of the review queue.
export default async function DashboardPage() {
  const { orgId } = await auth();
  // The demo deployment has no cabinet creation: staff and prospects get a
  // personal demo cabinet instead (docs/plans/cabinet-demo.md).
  if (!orgId && !isDemo()) {
    // A demo prospect has no business in the real app: send them to the demo.
    const base = demoAppUrl();
    if (base && isDemoProspect((await currentUser())?.publicMetadata)) {
      redirect(`${base}/dashboard`);
    }
    return <OrgOnboarding />;
  }

  const now = new Date();
  const ctx = await getPracticeContext();
  // Assistants and receptionists start on Programări (see canOpen).
  if (!canOpen(ctx, "today")) redirect(homeFor(ctx));

  // Today only: midnight to midnight in the server's zone, the same window
  // the calendar's day view uses.
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);

  // Azi is the signed-in clinician's OWN day: the draft queue is already
  // scoped to their visits (physician_id = memberId) and appointments are
  // narrowed to match. Team tasks live in the notifications centre.
  const [queue, feedbackMilestone, calendar] = await Promise.all([
    getReviewQueue(),
    // Best-effort — the prompt must never block the home route.
    getPendingFeedbackMilestone().catch(() => null),
    listCalendarDataForContext(ctx, { from: dayStart, to: dayEnd }).catch(
      () => null,
    ),
  ]);

  const isPhysician = isPhysicianCtx(ctx);
  // A physician sees only their own list. Assistants and receptionists keep
  // the whole day — coordinating every physician's schedule IS their job.
  const todaysAppointments =
    calendar && calendar.ok
      ? calendar.appointments
          .filter((a) => !isPhysician || a.physician.id === ctx.memberId)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      : [];


  // W9 readiness — "who is ready, who is not" (spec §6.4's last line). Best
  // effort and deliberately AFTER the appointment list: the day's schedule
  // must render even when the paperwork lookup fails. A null map means "we do
  // not know", which the badge renders as absent rather than as "nothing
  // outstanding" — the two must never look alike.
  const readiness =
    todaysAppointments.length > 0
      ? await readinessForAppointments(
          ctx.practiceId,
          todaysAppointments.map((a) => a.id),
        )
          .then((rows) => new Map(rows.map((r) => [r.appointmentRef, r])))
          .catch(() => undefined)
      : new Map();
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      {/* One column when the rail is empty: a half-width work column beside
          dead space reads as a page that failed to load. */}
      <div
        className={`grid max-w-6xl gap-8 p-8 ${
          feedbackMilestone ? "lg:grid-cols-2" : "lg:max-w-3xl"
        }`}
      >
        <div className="grid content-start gap-4">
          {/* Today's schedule leads the page: it is what the practice is
              actually doing right now, and every card opens the record the
              consultation starts from. */}
          <section className="grid gap-2">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
              Programările de azi
            </h2>
            {calendar && !calendar.ok ? (
              <div className="border border-warning bg-warning/10 p-4 text-sm text-foreground">
                {calendar.error.message}
              </div>
            ) : (
              <TodayAppointments
                appointments={todaysAppointments}
                memberId={ctx.memberId}
                isPhysician={isPhysician}
                readiness={readiness}
              />
            )}
          </section>

          {/* Drafts owed after clinic, directly under the day that produced
              them — the two halves of "what do I still have to do today"
              read as one column instead of facing each other. */}
          {!queue.ok ? (
            <div className="border border-warning bg-warning/10 p-4 text-sm text-foreground">
              {queue.error.message} Reîncărcați pagina pentru a reîncerca.
            </div>
          ) : queue.data.isPhysician ? (
            <ReviewQueue items={queue.data.items} now={now} />
          ) : (
            // Assistant/admin: no clinical content, no consultation-framed copy.
            <div className="grid gap-2 border border-border-muted bg-surface-card p-8">
              <p className="text-sm text-foreground">
                Panoul de lucru al cabinetului.
              </p>
              <p className="text-sm text-muted-foreground">
                Coada de revizuire a schițelor este vizibilă medicilor.
              </p>
            </div>
          )}

          {/* W9 — the front desk's worklist. Only the appointments with
              something outstanding, because that is the list a receptionist
              works through; the full day is the panel above. Hidden from a
              physician's own view: chasing paperwork is not their job, and
              their Azi page is already the review queue plus their day. */}
          {!isPhysician && (
            <section className="grid gap-2">
              <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Formulare de completat
              </h2>
              <ReadinessPanel
                appointments={todaysAppointments}
                readiness={readiness}
              />
            </section>
          )}
        </div>

        {/* The rail carries what is asked OF the user rather than owed BY
            them — today only the 30/90-day feedback prompt (TASK-097), so
            the rail is empty until a milestone comes due. */}
        <aside className="grid content-start gap-4">
          {feedbackMilestone && <FeedbackCard milestone={feedbackMilestone} />}
        </aside>
      </div>
    </main>
  );
}
