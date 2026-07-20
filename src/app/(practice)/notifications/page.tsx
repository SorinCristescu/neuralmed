import { getNotifications } from "@/features/notifications/server/actions";
import { NotificationCenter } from "@/components/features/notifications/NotificationCenter";

export const metadata = { title: "Notificări" };

// Notification center (TASK-063). Role-shaped aggregation of open escalations
// (tasks) + draft-ready reviews (physicians), high-priority first. High
// items also fire a content-minimal Web Push at creation.
export default async function NotificationsPage() {
  const { items } = await getNotifications();
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Notificări
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            Centrul de notificări
          </h1>
        </header>
        <NotificationCenter items={items} />
      </div>
    </main>
  );
}
