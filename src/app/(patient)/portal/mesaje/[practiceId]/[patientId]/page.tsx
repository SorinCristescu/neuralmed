import { notFound } from "next/navigation";

import { PortalThread } from "@/components/features/messages/PortalThread";
import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { getPortalThread } from "@/features/messages/server/portal";
import { portalContextFromClerk } from "@/features/portal/server/actions";

export const metadata = { title: "Mesaje" };

const UUID = /^[0-9a-f-]{36}$/i;

// One thread with a cabinet's Recepție, about one person of the account
// (ticket #90). The banner stays above it; opening it reads the answers.
export default async function PortalMessageThread({ params }: { params: Promise<{ practiceId: string; patientId: string }> }) {
  const { practiceId, patientId } = await params;
  if (!UUID.test(practiceId) || !UUID.test(patientId)) notFound();
  const ctx = await portalContextFromClerk();
  const thread = ctx ? await getPortalThread(ctx, practiceId, patientId) : null;
  if (!thread) notFound();
  const about = thread.person.relation === "care" ? ` · despre ${thread.person.fullName.split(" ")[0]}` : "";

  return (
    <PortalScreen
      title={thread.practice.name}
      subtitle={`Recepția${about}`}
      section={{ label: "Mesaje", href: "/portal/mesaje" }}
      back={{ label: "Mesaje", href: "/portal/mesaje" }}
    >
      <PortalThread practiceId={practiceId} patientId={patientId} messages={thread.messages} unread={thread.unread} />
    </PortalScreen>
  );
}
