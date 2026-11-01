"use client";

import { MessageThread } from "@/components/features/messages/MessageThread";
import { MessageAttachments } from "@/components/features/support/MessageAttachments";
import { markSupportTicketRead, replyToSupportTicket } from "@/features/support/server/actions";
import { SUPPORT_BODY_MAX, SUPPORT_PHI_NOTE, type SupportMessage, type SupportStatus } from "@/features/support/support";
import { notify } from "@/lib/toast";

/** The cabinet's side of a sesizare (#224): the thread with the NeuralMed team. */
export function CabinetSupportThread({
  id,
  messages,
  unread,
  status,
  attachmentUrls,
}: {
  id: string;
  messages: SupportMessage[];
  unread: boolean;
  status: SupportStatus;
  attachmentUrls: Record<string, string>;
}) {
  return (
    <MessageThread
      messages={messages}
      mine="cabinet"
      unread={unread ? 1 : 0}
      markRead={() => markSupportTicketRead({ id })}
      send={async (body) => {
        const res = await replyToSupportTicket({ id, body });
        if (!res.ok) notify.error(res.message);
        return { ok: res.ok };
      }}
      placeholder="Răspunsul pentru echipa NeuralMed"
      empty="Niciun mesaj"
      banner={SUPPORT_PHI_NOTE}
      maxLength={SUPPORT_BODY_MAX}
      otherName="Echipa NeuralMed"
      sendHint="Echipa NeuralMed vede răspunsul în sesizare; merge și ⌘/Ctrl + Enter"
      closedNote={status === "closed" ? "Sesizarea este închisă. Pentru o problemă nouă, trimiteți o sesizare nouă." : undefined}
      renderExtra={(m) => <MessageAttachments message={m} urls={attachmentUrls} />}
    />
  );
}
