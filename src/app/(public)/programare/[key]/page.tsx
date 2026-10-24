import type { ReactNode } from "react";

import { BrandLock } from "@/components/brand/brand-lock";
import { hoursRo } from "@/features/reception/selfService";
import { openAppointmentByKey } from "@/features/schedule/server/action-link";
import { formatAppTime } from "@/lib/datetime";

import { AppointmentButtons } from "./AppointmentButtons";

export const metadata = { title: "Programarea dumneavoastră", robots: { index: false } };
export const dynamic = "force-dynamic";

// Where the link in a Programare's e-mail lands (ticket #71, spec #65).
// Opening it changes nothing: mail scanners open links on their own, so only
// the buttons act (the unsubscribe page's rule). The key is the credential;
// `/programare` matches none of the protected matchers in src/proxy.ts.
// Replaced by the patient portal in stage 2.

const STATE_LINE: Record<string, string | null> = {
  booked: null,
  confirmed: "Prezența este confirmată. Vă așteptăm.",
  cancelled: "Programarea a fost anulată.",
  past: "Ora programării a trecut.",
};

export default async function AppointmentPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const page = await openAppointmentByKey(decodeURIComponent(key));

  if (!page.found) {
    return (
      <Shell>
        <div className="grid gap-3">
          <h1 className="text-2xl font-medium">Linkul nu este valid</h1>
          <p className="text-sm text-muted-foreground">
            Deschideți linkul complet din e-mail. Dacă tot nu merge, sunați la cabinet.
          </p>
        </div>
      </Shell>
    );
  }

  const phone = page.practicePhone;
  const callLine = phone ? `Sunați la cabinet, la ${phone}.` : "Vă rugăm să sunați la cabinet.";
  const live = page.state === "booked" || page.state === "confirmed";
  const details: [string, string][] = [
    ["Ziua", formatAppTime(page.startsAt, "EEEE, d MMMM yyyy")],
    ["Ora", formatAppTime(page.startsAt, "HH:mm")],
    ["Medic", page.physicianName],
    ["Tipul vizitei", page.visitTypeName],
    ...(page.address ? [["Adresa", page.address] as [string, string]] : []),
  ];
  const stateLine = STATE_LINE[page.state];

  return (
    <Shell>
      <div className="grid gap-2">
        <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">{page.practiceName}</p>
        <h1 className="text-2xl font-medium text-balance">Programarea dumneavoastră</h1>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        {details.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {stateLine && (
        <p
          role="status"
          className={
            page.state === "confirmed"
              ? "border border-success bg-success-soft p-3 text-sm"
              : "border border-border-muted p-3 text-sm"
          }
        >
          {stateLine}
        </p>
      )}
      <AppointmentButtons
        appointmentKey={decodeURIComponent(key)}
        canConfirm={page.canConfirm}
        canCancel={page.canCancel}
        callLine={callLine}
      />
      {live && <p className="text-sm text-muted-foreground">{deadlineLine(page.canCancel, page.cancelHours, phone)}</p>}
    </Shell>
  );
}

/** Until when the link cancels, and the Cabinet's phone for the rest. */
function deadlineLine(canCancel: boolean, cancelHours: number, phone: string | null): string {
  const call = phone ? `sunați la cabinet, la ${phone}` : "vă rugăm să sunați la cabinet";
  if (!canCancel) {
    return `Anularea din acest link se poate face cu cel puțin ${hoursRo(cancelHours)} înainte de programare. Acum, pentru anulare sau mutare, ${call}.`;
  }
  const until = cancelHours === 0 ? "până la ora programării" : `până cu ${hoursRo(cancelHours)} înainte de programare`;
  return `Puteți anula de aici ${until}. Pentru mutare, ${call}.`;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-svh place-items-center bg-background p-4 sm:p-6">
      <div className="grid w-full max-w-lg gap-6 border border-border-muted bg-card p-6 sm:p-10">
        <BrandLock />
        {children}
      </div>
    </main>
  );
}
