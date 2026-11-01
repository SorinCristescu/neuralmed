"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleDot, ExternalLink } from "lucide-react";

import { NMButton, nmButtonVariants } from "@/components/nm/button";
import { NMLabel } from "@/components/nm/input";
import { NMSelect, NMSelectContent, NMSelectItem, NMSelectTrigger, NMSelectValue } from "@/components/nm/select";
import { MessageThread } from "@/components/features/messages/MessageThread";
import { MessageAttachments } from "@/components/features/support/MessageAttachments";
import {
  createGithubIssueForTicket,
  markTicketReadByPlatform,
  replyToTicketAsPlatform,
  setTicketStatusAction,
} from "@/features/support/server/platformActions";
import {
  SUPPORT_BODY_MAX,
  SUPPORT_STATUSES,
  SUPPORT_STATUS_LABEL,
  formatTicketNumber,
  type SupportMessage,
  type SupportStatus,
} from "@/features/support/support";
import { notify } from "@/lib/toast";

// Platformă › Suport › one sesizare (#225): its state, its GitHub issue and
// the team's side of the thread.

export function TicketStatusSelect({ id, status }: { id: string; status: SupportStatus }) {
  const router = useRouter();
  const [value, setValue] = React.useState(status);
  const [pending, setPending] = React.useState(false);
  return (
    <div className="grid gap-2">
      <NMLabel htmlFor="sesizare-stare">Stare</NMLabel>
      <NMSelect
        value={value}
        disabled={pending}
        onValueChange={async (next) => {
          const prev = value;
          setValue(next as SupportStatus);
          setPending(true);
          const res = await setTicketStatusAction({ id, status: next });
          setPending(false);
          if (!res.ok) {
            setValue(prev);
            notify.error("Starea nu a putut fi schimbată.");
            return;
          }
          notify.success(`Sesizarea este acum: ${SUPPORT_STATUS_LABEL[next as SupportStatus]}.`);
          router.refresh();
        }}
      >
        <NMSelectTrigger id="sesizare-stare" aria-label="Stare">
          <NMSelectValue />
        </NMSelectTrigger>
        <NMSelectContent>
          {SUPPORT_STATUSES.map((s) => (
            <NMSelectItem key={s} value={s}>
              {SUPPORT_STATUS_LABEL[s]}
            </NMSelectItem>
          ))}
        </NMSelectContent>
      </NMSelect>
    </div>
  );
}

export function GithubIssueButton({
  id,
  issue,
  configured,
}: {
  id: string;
  issue: { number: number; url: string } | null;
  configured: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  if (issue) {
    return (
      <a href={issue.url} target="_blank" rel="noreferrer" className={nmButtonVariants({ variant: "ghost", size: "sm" })}>
        <CircleDot aria-hidden />
        Issue #{issue.number}
        <ExternalLink aria-hidden />
      </a>
    );
  }
  return (
    <NMButton
      type="button"
      variant="ghost"
      size="sm"
      disabled={pending || !configured}
      hint="Deschide un issue în GitHub cu numărul, tipul, ecranul și descrierea sesizării; fără e-mailul expeditorului"
      disabledHint={configured ? "Se creează…" : "Legătura cu GitHub nu este configurată (GITHUB_ISSUES_TOKEN)"}
      onClick={async () => {
        setPending(true);
        try {
          const res = await createGithubIssueForTicket({ id });
          if (!res.ok) {
            notify.error(res.message);
            return;
          }
          notify.success(`Issue-ul #${res.number} a fost creat în GitHub.`);
          router.refresh();
        } catch {
          notify.error("Issue-ul nu a putut fi creat. Încercați din nou.");
        } finally {
          setPending(false);
        }
      }}
    >
      <CircleDot aria-hidden />
      {pending ? "Se creează…" : "Creează issue în GitHub"}
    </NMButton>
  );
}

export function PlatformSupportThread({
  id,
  number,
  messages,
  unread,
  status,
  attachmentUrls,
}: {
  id: string;
  number: number;
  messages: SupportMessage[];
  unread: boolean;
  status: SupportStatus;
  attachmentUrls: Record<string, string>;
}) {
  return (
    <MessageThread
      messages={messages}
      mine="platform"
      unread={unread ? 1 : 0}
      markRead={() => markTicketReadByPlatform({ id })}
      send={async (body) => {
        const res = await replyToTicketAsPlatform({ id, body });
        if (!res.ok) notify.error(res.message);
        return { ok: res.ok };
      }}
      placeholder={`Răspunsul la sesizarea ${formatTicketNumber(number)}`}
      empty="Niciun mesaj"
      banner={`Răspunsul ajunge la expeditor în aplicație, ca răspuns la sesizarea ${formatTicketNumber(number)}.`}
      maxLength={SUPPORT_BODY_MAX}
      otherName="Cabinetul"
      sendHint="Expeditorul vede răspunsul în Suport; merge și ⌘/Ctrl + Enter"
      closedNote={status === "closed" ? "Sesizarea este închisă. Schimbați starea ca să răspundeți." : undefined}
      renderExtra={(m) => <MessageAttachments message={m} urls={attachmentUrls} />}
      ownName={(m) => m.authorName}
    />
  );
}
