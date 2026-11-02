import { notFound } from "next/navigation";

import { TestCallLoader } from "@/components/features/telemedicine/call/TestCallLoader";
import { telemedicineEnabled } from "@/features/telemedicine/eligibility";
import { testCallStatus } from "@/features/telemedicine/server/test-call";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";
import { formatAppTime } from "@/lib/datetime";
import { eq } from "drizzle-orm";

export const metadata = { title: "Apelul de test" };

// The test call for Teleconsultații (#253, Q-A7): once per doctor, with a
// simulated patient. Under Profil because it is the doctor's own, not the
// cabinet's: a doctor who is not an Admin never sees Organizație.
export default async function TestCallPage() {
  if (!telemedicineEnabled()) notFound();
  const ctx = await getPracticeContext();
  const status = await testCallStatus(ctx);
  const [me] = await db1.select({ name: members.displayName }).from(members).where(eq(members.id, ctx.memberId));
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Telemedicină</p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">Apelul de test</h1>
          <p className="max-w-prose text-sm text-muted-foreground">
            Două minute, cu un pacient simulat: verificați camera și microfonul, primiți pacientul din sala de așteptare și vedeți
            cum arată apelul. Pacienții vă pot programa video abia după primul test reușit.
          </p>
        </header>
        {!isPhysician(ctx) ? (
          <p className="text-sm">Apelul de test e pentru medici.</p>
        ) : !status.practiceEnabled ? (
          <p className="text-sm">Telemedicina nu e pornită în cabinet. Adminul o pornește din Organizație › Telemedicină.</p>
        ) : (
          <>
            {status.passedAt && (
              <p className="font-mono text-xs text-muted-foreground" data-doc="test-trecut">
                Ați trecut testul pe {formatAppTime(new Date(status.passedAt), "d MMMM yyyy")}. Îl puteți repeta oricând.
              </p>
            )}
            <TestCallLoader doctorName={me?.name ?? "Medic"} />
          </>
        )}
      </div>
    </main>
  );
}
