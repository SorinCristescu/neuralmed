import { auth, currentUser } from "@clerk/nextjs/server";
import { DoorOpen } from "lucide-react";
import { redirect } from "next/navigation";

import { ReviewQueue } from "@/components/features/dashboard/ReviewQueue";
import { DirectArrivalDialog } from "@/components/features/schedule/DirectArrivalDialog";
import { NMButton } from "@/components/nm/button";
import { TodayAppointments } from "@/components/features/dashboard/TodayAppointments";
import { FeedbackCard } from "@/components/features/feedback/FeedbackCard";
import { getPendingFeedbackMilestone } from "@/features/feedback/server/actions";
import { ReadinessPanel } from "@/components/features/onboarding/ReadinessPanel";
import { readinessForAppointments } from "@/features/onboarding/server/assign";
import { listCalendarDataForContext } from "@/features/schedule/server/appointments";
import { getReviewQueue } from "@/features/scribe/server/actions";
import {
  canOpen,
  canSchedule,
  homeFor,
  isPhysician as isPhysicianCtx,
} from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { formatAppTime, fromAppTime } from "@/lib/datetime";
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

  // Today only: Romania's midnight to midnight, the window the calendar's
  // day view uses. The server runs in UTC, so its own midnight would put
  // the first three hours of the day (a patient Venit direct at 01:00) on
  // the wrong Azi.
  const wallToday = formatAppTime(now, "yyyy-MM-dd");
  const dayStart = fromAppTime(`${wallToday}T00:00:00`);
  const dayEnd = fromAppTime(`${wallToday}T23:59:59.999`);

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
      <div className="grid gap-8 p-8">
        {/* What is asked OF the user rather than owed BY them — today only
            the 30/90-day feedback prompt (TASK-097). Rare, so it heads the
            page instead of holding a rail open beside the lists. */}
        {feedbackMilestone && (
          <div className="max-w-xl">
            <FeedbackCard milestone={feedbackMilestone} />
          </div>
        )}

        {/* The day's lists side by side on a desktop, one under the other on
            a tablet or a phone, where a third of the width is too narrow for
            an appointment row. */}
        <div
          className={`grid items-start gap-8 [&>*]:min-w-0 ${isPhysician ? "xl:grid-cols-2" : "xl:grid-cols-3"}`}
        >
          {/* Today's schedule leads the page: it is what the practice is
              actually doing right now, and every card opens the record the
              consultation starts from. */}
          <section className="grid gap-2">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                Programările de azi
              </h2>
              {/* Pacient sosit (ticket #10): a Venit direct patient joins today's list. */}
              {calendar?.ok && canSchedule(ctx) && (
                <DirectArrivalDialog
                  physicians={calendar.physicians}
                  visitTypes={calendar.visitTypes}
                  defaultPhysicianId={isPhysician ? ctx.memberId : undefined}
                >
                  <NMButton type="button" size="sm" variant="ghost">
                    <DoorOpen />
                    Pacient sosit
                  </NMButton>
                </DirectArrivalDialog>
              )}
            </div>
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

          {/* Drafts owed after clinic, next to the day that produced them. */}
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
      </div>
    </main>
  );
}
