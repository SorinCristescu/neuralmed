import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { CabinetThread } from "@/components/features/messages/CabinetThread";
import { ReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { Hint } from "@/components/ui/hint";
import { getPracticeContext } from "@/lib/auth/context";
import { getThreadForContext } from "@/features/messages/server/inbox";

export const metadata = { title: "Mesaje" };

// One patient's thread with the Recepție (ticket #90). Opening it reads the
// patient's Mesaje; the answer reaches them in the portal, by push and, the
// first time, by e-mail.
export default async function MessageThreadPage({ params }: { params: Promise<{ patientId: string }> }) {
  const { patientId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(patientId)) notFound();
  const ctx = await getPracticeContext();
  const thread = await getThreadForContext(ctx, patientId);
  if (!thread) notFound();
  return (
    <section className="grid max-w-3xl gap-4 p-8 pt-6">
      <ReportBreadcrumbTrail labels={[thread.patient.fullName]} />
      <Hint text="Înapoi la lista de conversații" side="right">
        <Link href="/mesaje" className="flex w-fit items-center gap-1 font-mono text-xs uppercase tracking-[0.04em] text-primary lg:hidden">
          <ChevronLeft aria-hidden className="size-4" />
          Mesaje
        </Link>
      </Hint>
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-sans text-lg font-semibold">{thread.patient.fullName}</h2>
        <Hint text="Datele, istoricul și documentele pacientului" side="left">
          <Link href={`/patients/${thread.patient.id}`} className="font-mono text-xs uppercase tracking-[0.04em] text-primary hover:underline">
            Fișa pacientului
          </Link>
        </Hint>
      </header>
      <CabinetThread patientId={thread.patient.id} messages={thread.messages} unread={thread.unread} />
    </section>
  );
}
