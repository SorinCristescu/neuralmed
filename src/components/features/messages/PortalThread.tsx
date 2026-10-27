"use client";

import { MessageThread } from "@/components/features/messages/MessageThread";
import type { ThreadMessage } from "@/features/messages/messages";
import { markMyThreadRead, sendMyMessage } from "@/features/messages/server/portal-actions";

/** The patient's side of a thread with a cabinet's Recepție (ticket #90). */
export function PortalThread({
  practiceId,
  patientId,
  messages,
  unread,
}: {
  practiceId: string;
  patientId: string;
  messages: ThreadMessage[];
  unread: number;
}) {
  return (
    <MessageThread
      inPortal
      messages={messages}
      mine="patient"
      unread={unread}
      markRead={() => markMyThreadRead({ practiceId, patientId })}
      send={(body) => sendMyMessage({ practiceId, patientId, body })}
      placeholder="Mesaj pentru recepție"
      empty="Scrieți recepției pentru programări sau întrebări administrative"
    />
  );
}
