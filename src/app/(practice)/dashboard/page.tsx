import { auth, currentUser } from "@clerk/nextjs/server";
import { DoorOpen } from "lucide-react";
import { redirect } from "next/navigation";

import { DayListHeader, DaySection } from "@/components/features/dashboard/DayList";
import { parseSortDir, sortByDate, sortHref } from "@/components/features/dashboard/day-sort";
import { ReviewQueue } from "@/components/features/dashboard/ReviewQueue";
import { DirectArrivalDialog } from "@/components/features/schedule/DirectArrivalDialog";
import { NMButton } from "@/components/nm/button";
import { TodayAppointments } from "@/components/features/dashboard/TodayAppointments";
import { ReadinessPanel } from "@/components/features/onboarding/ReadinessPanel";
import { readinessForAppointments } from "@/features/onboarding/server/assign";
import { listCalendarDataForContext } from "@/features/schedule/server/appointments";
import { getReviewQueue } from "@/features/scribe/server/actions";
import { canOpen, canSchedule, homeFor, todayView } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { formatAppTime, fromAppTime } from "@/lib/datetime";
import { isPatientAccount } from "@/lib/auth/account-kind";
import { isDemo } from "@/lib/demo/mode";
import { demoAppUrl, isDemoProspect } from "@/lib/demo/access";

import { OrgOnboarding } from "./org-onboarding";
import Link from "next/link";
import { telemedicineEnabled } from "@/features/telemedicine/eligibility";
import { testCallStatus } from "@/features/telemedicine/server/test-call";
import { keepDemoTeleconsultOpen } from "@/lib/demo/teleconsult";

export const metadata = { title: "Azi" };

// Azi (TASK-043, #38): the day's work in the order it happens. A physician
// sees their own appointments and the oldest-first draft review queue (the
// magic-moment list); the front desk (Recepție, Asistentă, an admin without a
// clinical role) the whole cabinet's appointments and the paperwork still
// outstanding (todayView).
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ programari?: string; schite?: string }>;
}) {
  const { orgId } = await auth();
  // The demo deployment has no cabinet creation: staff and prospects get a
  // personal demo cabinet instead (docs/plans/cabinet-demo.md).
  if (!orgId && !isDemo()) {
    // A demo prospect has no business in the real app: send them to the demo.
    const base = demoAppUrl();
    const user = await currentUser();
    if (base && isDemoProspect(user?.publicMetadata)) {
      redirect(`${base}/dashboard`);
    }
    // A patient account (#85) has no cabinet to create: its home is the portal.
    if (isPatientAccount(user)) redirect("/portal");
    return <OrgOnboarding />;
  }

  const now = new Date();
  const ctx = await getPracticeContext();
  // A member with no role yet has no Azi (see canOpen).
  if (!canOpen(ctx, "today")) redirect(homeFor(ctx));
  const view = todayView(ctx);
  // Each list's date order, from its header (#170).
  const params = await searchParams;
  const order = {
    programari: parseSortDir(params.programari),
    schite: parseSortDir(params.schite),
  };

  // Today only: Romania's midnight to midnight, the window the calendar's
  // day view uses. The server runs in UTC, so its own midnight would put
  // the first three hours of the day (a patient Venit direct at 01:00) on
  // the wrong Azi.
  // Demo: the doctor's Teleconsultație of the day stays in an open call (#257).
  await keepDemoTeleconsultOpen(ctx, now).catch(() => undefined);

  const wallToday = formatAppTime(now, "yyyy-MM-dd");
  const dayStart = fromAppTime(`${wallToday}T00:00:00`);
  const dayEnd = fromAppTime(`${wallToday}T23:59:59.999`);

  // A physician's Azi is their OWN day: the draft queue is scoped to their
  // visits (physician_id = memberId) and appointments are narrowed to match.
  // The front desk's is the whole cabinet's. Team tasks live in the
  // notifications centre.
  const [queue, calendar] = await Promise.all([
    view.drafts ? getReviewQueue() : null,
    listCalendarDataForContext(ctx, { from: dayStart, to: dayEnd }).catch(
      () => null,
    ),
  ]);

  // A physician sees only their own list. The front desk keeps the whole
  // day — coordinating every physician's schedule IS their job.
  const ownDay = view.scope === "own";
  const todaysAppointments =
    calendar && calendar.ok
      ? sortByDate(
          calendar.appointments.filter((a) => !ownDay || a.physician.id === ctx.memberId),
          (a) => a.startsAt,
          order.programari,
        )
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
  // A doctor picked for Teleconsultații owes the test call once (#253, Q-A7).
  const testCall =
    ownDay && telemedicineEnabled() ? await testCallStatus(ctx).catch(() => null) : null;
  const testCallDue = testCall?.practiceEnabled && testCall.picked && !testCall.passedAt;
  return (
    // On a wide screen the lists sit side by side and fill the height: each
    // keeps its title and sort in place and scrolls its own rows. Stacked
    // (phone, tablet), the page scrolls as a whole.
    <main className="flex min-h-0 flex-1 flex-col overflow-y-auto xl:overflow-hidden">
      {testCallDue && (
        <div className="px-8 pt-8" data-doc="indemn-apel-test">
          <div className="flex flex-wrap items-center justify-between gap-3 border border-primary bg-primary-soft p-4 text-sm">
            <p>
              <b>Teleconsultații:</b> faceți o dată apelul de test, cu un pacient simulat (două minute). Abia apoi pacienții vă pot
              programa video.
            </p>
            <Link
              href="/profile/test-call"
              className="inline-flex h-9 items-center bg-primary px-4 font-mono text-xs uppercase tracking-[0.04em] text-white hover:bg-primary/90"
            >
              Fă apelul de test
            </Link>
          </div>
        </div>
      )}
      <div className="grid gap-8 p-8 xl:min-h-0 xl:flex-1 xl:grid-rows-[minmax(0,1fr)]">
        {/* The day's lists side by side on a desktop, one under the other on
            a tablet or a phone, where a third of the width is too narrow for
            an appointment row. */}
        <div
          className="grid items-start gap-8 [&>*]:min-w-0 xl:h-full xl:auto-rows-[minmax(0,1fr)] xl:grid-cols-2 xl:items-stretch"
        >
          {/* Today's schedule leads the page: it is what the practice is
              actually doing right now, and every card opens the record the
              consultation starts from. */}
          <DaySection
            header={
              <DayListHeader
                title="Programările de azi"
                sort={todaysAppointments.length > 1 ? order.programari : undefined}
                sortHref={sortHref(order, "programari", order.programari)}
                action={
                  // Pacient sosit (ticket #10): a Venit direct patient joins today's list.
                  calendar?.ok &&
                  canSchedule(ctx) && (
                    <DirectArrivalDialog
                      physicians={calendar.physicians}
                      visitTypes={calendar.visitTypes}
                      defaultPhysicianId={ownDay ? ctx.memberId : undefined}
                    >
                      <NMButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        hint="Adăugați în lista de azi un pacient venit fără programare"
                      >
                        <DoorOpen />
                        Pacient sosit
                      </NMButton>
                    </DirectArrivalDialog>
                  )
                }
              />
            }
          >
            {calendar && !calendar.ok ? (
              <div className="border border-warning bg-warning/10 p-4 text-sm text-foreground">
                {calendar.error.message}
              </div>
            ) : (
              <TodayAppointments
                appointments={todaysAppointments}
                memberId={ctx.memberId}
                isPhysician={ownDay}
                readiness={readiness}
              />
            )}
          </DaySection>

          {/* Drafts owed after clinic, next to the day that produced them. */}
          {queue &&
            (!queue.ok ? (
              <div className="border border-warning bg-warning/10 p-4 text-sm text-foreground">
                {queue.error.message} Reîncărcați pagina pentru a reîncerca.
              </div>
            ) : (
              <ReviewQueue
                items={sortByDate(queue.data.items, (i) => i.draftReadyAt, order.schite)}
                now={now}
                sort={order.schite}
                sortHref={sortHref(order, "schite", order.schite)}
              />
            ))}

          {/* W9 — the front desk's worklist. Only the appointments with
              something outstanding, because that is the list a receptionist
              works through; the full day is the panel above. Hidden from a
              physician's own view: chasing paperwork is not their job, and
              their Azi page is already the review queue plus their day. */}
          {view.formsToComplete && (
            <DaySection header={<DayListHeader title="Formulare de completat" />}>
              <ReadinessPanel
                appointments={todaysAppointments}
                readiness={readiness}
              />
            </DaySection>
          )}
        </div>
      </div>
    </main>
  );
}
