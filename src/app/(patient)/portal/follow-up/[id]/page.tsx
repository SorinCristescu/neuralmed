import { notFound } from "next/navigation";

import { FollowupAnswer } from "@/components/features/followup/FollowupAnswer";
import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { getMyFollowup } from "@/features/portal/server/actions";

export const metadata = { title: "Follow-up" };

// A follow-up waiting for an answer (ticket #93), from the e-mail, the push
// or «De completat». Answered, or not one of the account's: a 404.
export default async function PortalFollowup({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const followup = await getMyFollowup(id);
  if (!followup) notFound();
  return (
    <PortalScreen
      title="Follow-up"
      subtitle={`${followup.physicianName} · ${followup.practiceName}${followup.personName ? ` · ${followup.personName}` : ""}`}
      section={{ label: "Acasă", href: "/portal" }}
      back={{ label: "Acasă", href: "/portal" }}
    >
      <FollowupAnswer followupId={followup.id} schema={followup.schema} physicianName={followup.physicianName} />
    </PortalScreen>
  );
}
