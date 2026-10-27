import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { Avatar, Badge, Empty, List, Row } from "@/components/features/portal/shell/pieces";
import { previewOf } from "@/features/messages/messages";
import { listPortalThreads } from "@/features/messages/server/portal";
import { portalContextFromClerk } from "@/features/portal/server/actions";
import { formatAppTime } from "@/lib/datetime";

export const metadata = { title: "Mesaje" };

// The Mesaje with the Recepție (ticket #90): one thread per person of the
// account and cabinet they attend, the latest first.
export default async function PortalMessages() {
  const ctx = await portalContextFromClerk();
  const threads = ctx ? await listPortalThreads(ctx) : [];
  const people = new Set(threads.map((t) => t.patientId));

  return (
    <PortalScreen title="Mesaje" subtitle="Cu recepția cabinetelor" section={{ label: "Mesaje", href: "/portal/mesaje" }}>
      {threads.length === 0 ? (
        <Empty>Niciun cabinet încă</Empty>
      ) : (
        <List>
          {threads.map((t) => (
            <Row
              key={`${t.practiceId}-${t.patientId}`}
              href={`/portal/mesaje/${t.practiceId}/${t.patientId}`}
              leading={<Avatar name={t.practiceName} />}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {t.practiceName}
                  {(people.size > 1 || t.relation === "care") && <Badge tone="muted">{t.personName.split(" ")[0]}</Badge>}
                </span>
              }
              subtitle={<span className="line-clamp-1">{previewOf(t.last, "patient") ?? "Scrieți recepției pentru programări sau întrebări administrative"}</span>}
              meta={
                t.unread > 0 ? (
                  <span className="inline-block min-w-5 rounded-full bg-primary px-1 text-center text-[10px] leading-5 text-white" aria-label={`${t.unread} necitite`}>
                    {t.unread}
                  </span>
                ) : t.last ? (
                  formatAppTime(t.last.createdAt, "d MMM")
                ) : undefined
              }
            />
          ))}
        </List>
      )}
    </PortalScreen>
  );
}
