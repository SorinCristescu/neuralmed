import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { ReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { CabinetSupportThread } from "@/components/features/support/CabinetSupportThread";
import { Hint } from "@/components/ui/hint";
import { signedAttachmentUrls } from "@/features/support/server/attachments";
import { cabinetSender } from "@/features/support/server/sender";
import { getThreadFor } from "@/features/support/server/tickets";
import { SUPPORT_CATEGORY_LABEL, SUPPORT_STATUS_LABEL, formatTicketNumber } from "@/features/support/support";
import { formatAppTime } from "@/lib/datetime";

export const metadata = { title: "Suport" };

// One sesizare (#224): its number, type, state and screen, and the thread
// with the NeuralMed team. Opening it reads the team's replies.
export default async function SupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const sender = await cabinetSender();
  const thread = sender ? await getThreadFor(sender, id) : null;
  if (!thread) notFound();
  const number = formatTicketNumber(thread.number);
  const attachmentUrls = await signedAttachmentUrls(thread.messages.flatMap((m) => m.attachments));
  return (
    <section className="grid max-w-3xl gap-4 p-8 pt-6">
      <ReportBreadcrumbTrail labels={[number]} />
      <Hint text="Înapoi la lista de sesizări" side="right">
        <Link href="/support" className="flex w-fit items-center gap-1 font-mono text-xs uppercase tracking-[0.04em] text-primary lg:hidden">
          <ChevronLeft aria-hidden className="size-4" />
          Suport
        </Link>
      </Hint>
      <header className="grid gap-2">
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground" data-doc="numar-sesizare">
          Sesizarea {number} · {SUPPORT_CATEGORY_LABEL[thread.category]}
        </p>
        <h2 className="font-sans text-lg font-semibold">{thread.subject}</h2>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
          <div className="flex gap-1">
            <dt>Stare:</dt>
            <dd className="text-foreground">{SUPPORT_STATUS_LABEL[thread.status]}</dd>
          </div>
          <div className="flex gap-1">
            <dt>Trimisă:</dt>
            <dd>
              <time dateTime={thread.createdAt}>{formatAppTime(thread.createdAt, "d MMM yyyy, HH:mm")}</time>
            </dd>
          </div>
          {thread.pagePath && (
            <div className="flex gap-1">
              <dt>Ecran:</dt>
              <dd className="normal-case">{thread.pagePath}</dd>
            </div>
          )}
        </dl>
      </header>
      <CabinetSupportThread id={thread.id} messages={thread.messages} unread={thread.unread} status={thread.status} attachmentUrls={attachmentUrls} />
    </section>
  );
}
