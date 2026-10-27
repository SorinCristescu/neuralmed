import { AppointmentButtons } from "@/components/features/schedule/self-service/AppointmentButtons";
import { callLineFor, deadlineLine } from "@/features/schedule/move-days";
import { appointmentPagePath } from "@/features/schedule/server/action-key";
import { openAppointmentByKey } from "@/features/schedule/server/action-link";
import { formatAppTime } from "@/lib/datetime";

import { cancelFromLink, confirmFromLink } from "./actions";
import { InvalidLink, Shell } from "./Shell";

export const metadata = { title: "Programarea dumneavoastră", robots: { index: false } };
export const dynamic = "force-dynamic";

// Where the link in a Programare's e-mail lands (tickets #71 and #72, spec
// #65). Opening it changes nothing: mail scanners open links on their own, so
// only the buttons act (the unsubscribe page's rule). «Mut» opens
// /programare/<key>/mut, which shows the free hours and moves only on a
// press. The key is the credential; `/programare` matches none of the
// protected matchers in src/proxy.ts.
// Once patient accounts are on (PATIENT_ACCOUNTS_ENABLED), the e-mails link to
// the Programare in the portal instead (#86); this page stays for the links
// already sent.

const STATE_LINE: Record<string, string | null> = {
  booked: null,
  confirmed: "Prezența este confirmată. Vă așteptăm.",
  cancelled: "Programarea a fost anulată.",
  past: "Ora programării a trecut.",
};

export default async function AppointmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<{ mutata?: string }>;
}) {
  const { key } = await params;
  const { mutata } = await searchParams;
  const page = await openAppointmentByKey(key);

  if (!page.found) {
    return (
      <Shell>
        <InvalidLink />
      </Shell>
    );
  }

  const phone = page.practicePhone;
  const callLine = callLineFor(phone);
  const live = page.state === "booked" || page.state === "confirmed";
  const details: [string, string][] = [
    ["Ziua", formatAppTime(page.startsAt, "EEEE, d MMMM yyyy")],
    ["Ora", formatAppTime(page.startsAt, "HH:mm")],
    ["Medic", page.physicianName],
    ["Tipul vizitei", page.visitTypeName],
    ...(page.address ? [["Adresa", page.address] as [string, string]] : []),
  ];
  // Back from «Mut»: the details above already show the new hour.
  const stateLine =
    mutata && live ? "Programarea a fost mutată. Noua oră este cea de mai sus." : STATE_LINE[page.state];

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
            page.state === "confirmed" || (mutata && live)
              ? "border border-success bg-success-soft p-3 text-sm"
              : "border border-border-muted p-3 text-sm"
          }
        >
          {stateLine}
        </p>
      )}
      <AppointmentButtons
        onConfirm={confirmFromLink.bind(null, key)}
        onCancel={cancelFromLink.bind(null, key)}
        canConfirm={page.canConfirm}
        canCancel={page.canCancel}
        moveHref={page.canMove ? `${appointmentPagePath(key)}/mut` : null}
        callLine={callLine}
      />
      {live && (
        <p className="text-sm text-muted-foreground">
          {deadlineLine(page.canCancel || page.canMove, page.cancelHours, phone)}
        </p>
      )}
    </Shell>
  );
}

