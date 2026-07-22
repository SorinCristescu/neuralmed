import { auth } from "@clerk/nextjs/server";

import { ReviewQueue } from "@/components/features/dashboard/ReviewQueue";
import { TaskList } from "@/components/features/tasks/TaskList";
import { FeedbackCard } from "@/components/features/feedback/FeedbackCard";
import { getPendingFeedbackMilestone } from "@/features/feedback/server/actions";
import { getReviewQueue } from "@/features/scribe/server/actions";
import { getOpenTasks } from "@/features/tasks/server/actions";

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

  const [queue, openTasks, feedbackMilestone] = await Promise.all([
    getReviewQueue(),
    getOpenTasks(),
    // Best-effort — the prompt must never block the home route.
    getPendingFeedbackMilestone().catch(() => null),
  ]);
  const now = new Date();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-5xl gap-8 p-8 lg:grid-cols-[1fr_18rem]">
        <div className="grid content-start gap-4">
          {/* 30/90-day structured feedback (TASK-097). */}
          {feedbackMilestone && <FeedbackCard milestone={feedbackMilestone} />}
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
                Sarcinile echipei — conversații de preluat, alerte de urgență
                — apar în panoul de sarcini.
              </p>
            </div>
          )}
        </div>

        <aside className="grid content-start gap-3">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Sarcini
          </h2>
          {openTasks.ok ? (
            <TaskList tasks={openTasks.tasks} now={now} />
          ) : (
            <div className="border border-border-muted bg-surface-card p-4 text-sm text-muted-foreground">
              Sarcinile nu au putut fi încărcate.
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
