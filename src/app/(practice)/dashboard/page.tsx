import { auth } from "@clerk/nextjs/server";

import { ReviewQueue } from "@/components/features/dashboard/ReviewQueue";
import { TodayAppointments } from "@/components/features/dashboard/TodayAppointments";
import { FeedbackCard } from "@/components/features/feedback/FeedbackCard";
import { getPendingFeedbackMilestone } from "@/features/feedback/server/actions";
import { listCalendarDataForContext } from "@/features/schedule/server/appointments";
import { getReviewQueue } from "@/features/scribe/server/actions";
import { isPhysician as isPhysicianCtx } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

import { OrgOnboarding } from "./org-onboarding";

export const metadata = { title: "Azi" };

// Physician home (TASK-043, PRD § Dashboard / Review Queue): main column is
// the oldest-first draft review queue (the magic-moment list), right rail is
// today's schedule + tasks. Non-physicians get an empty clinical queue (the
// action returns no clinical content for them) plus the same rail.
export default async function DashboardPage() {
  const { orgId } = await auth();
  if (!orgId) {
    return <OrgOnboarding />;
  }

  const now = new Date();
  const ctx = await getPracticeContext();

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

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-6xl gap-8 p-8 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          {/* 30/90-day structured feedback (TASK-097). */}
          {feedbackMilestone && <FeedbackCard milestone={feedbackMilestone} />}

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
              />
            )}
          </section>
        </div>

        {/* Drafts waiting on the physician sit in the rail — work owed after
            clinic, beside the day that is still running. */}
        <aside className="grid content-start gap-4">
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
        </aside>
      </div>
    </main>
  );
}
