import Link from "next/link";
import { notFound } from "next/navigation";

import { DemoMailbox } from "@/components/features/demo/DemoMailbox";
import { getPracticeContext } from "@/lib/auth/context";
import { listDemoMail } from "@/lib/demo/mailbox";
import { isDemo } from "@/lib/demo/mode";

// Configurator demo › Emailuri către pacienți (#95): the simulated inbox.
export const metadata = { title: "Emailuri către pacienți" };
export const dynamic = "force-dynamic";

export default async function DemoMailboxPage() {
  if (!isDemo()) notFound();
  const ctx = await getPracticeContext();
  const mails = await listDemoMail(ctx.practiceId);
  return (
    <main className="flex flex-1 flex-col gap-6 overflow-y-auto p-8">
      <div className="grid max-w-5xl gap-1">
        <Link href="/demo-cabinet" className="w-fit font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground hover:text-foreground">
          ← Configurator demo
        </Link>
        <h1 className="font-heading text-2xl font-semibold">Emailuri către pacienți</h1>
        <p className="text-sm text-muted-foreground">
          Tot ce a trimis cabinetul demo pacienților, așa cum îl primesc ei: confirmări, mutări, mementouri, formulare.
          Adresele din datele demo sunt fictive, așa că emailurile lor rămân doar aici.
        </p>
      </div>
      <DemoMailbox mails={mails} />
    </main>
  );
}
