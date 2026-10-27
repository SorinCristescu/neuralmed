"use client";

import { MessageThread } from "@/components/features/messages/MessageThread";
import { STANDARD_REPLY, type ThreadMessage } from "@/features/messages/messages";
import { markPatientThreadRead, replyToPatient } from "@/features/messages/server/inbox-actions";

/** The Recepție's side of a thread (ticket #90). */
export function CabinetThread({ patientId, messages, unread }: { patientId: string; messages: ThreadMessage[]; unread: number }) {
  return (
    <MessageThread
      messages={messages}
      mine="practice"
      unread={unread}
      markRead={() => markPatientThreadRead({ patientId })}
      send={(body) => replyToPatient({ patientId, body })}
      placeholder="Răspunsul pentru pacient"
      empty="Niciun mesaj"
      standardReply={STANDARD_REPLY}
    />
  );
}
