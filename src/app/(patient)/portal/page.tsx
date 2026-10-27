import { PortalIdentityForm } from "@/components/features/portal/PortalIdentityForm";
import { CONTACT_MESSAGE } from "@/components/features/portal/portalLinkCopy";
import { getPortalFamily, getPortalLinkState, getPortalRecord } from "@/features/portal/server/actions";
import type { PortalPerson } from "@/features/portal/server/practices";
import { getPortabilityView } from "@/features/portability/server/actions";
import { PortabilityCard } from "@/components/features/portability/PortabilityCard";

export const metadata = { title: "Portal pacient" };

// Patient portal (TASK-059, FR-025): the signed-in patient's own record —
// visits with their plain-language summaries, prescriptions (PDF), consent
// status. Auth is Clerk (magic-link/email sign-in per dashboard config, the
// proxy gate requires a session); the account↔record binding happens on
// first load from Clerk-VERIFIED phone/email only, and RLS (0032) makes
// anything beyond own-data unreachable.

const CONSENT_LABELS: Record<string, string> = {
  audio_recording: "Înregistrare audio a consultațiilor",
  data_processing: "Prelucrarea datelor medicale",
  contact: "Contact prin telefon și email",
};

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Bucharest",
  });

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-3">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

const Empty = ({ text }: { text: string }) => (
  <p className="text-sm text-faint">{text}</p>
);

/**
 * The account's people (#82): the holder and the Persoane în grijă, each with
 * the cabinets they attend. Shown only when there is more than one; choosing
 * one opens their record. The full start screen follows the approved
 * prototype (#81) in the portal tickets after this one.
 */
function Family({ people, current }: { people: PortalPerson[]; current: string }) {
  return (
    <Section title="Familia mea">
      <ul className="grid gap-px border border-border-muted bg-border-muted">
        {people.map((p) => {
          const on = p.id === current;
          return (
            <li key={p.id}>
              <a
                href={`/portal?pacient=${p.id}`}
                aria-current={on ? "page" : undefined}
                className={`flex flex-wrap items-center justify-between gap-3 bg-card p-4 transition-colors duration-150 hover:bg-primary hover:text-white ${on ? "outline outline-1 -outline-offset-1 outline-primary" : ""}`}
              >
                <span className="grid gap-0.5">
                  <span className="font-medium">{p.fullName}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.relation === "self" ? "Eu" : "În grija mea"}
                    {p.practices.length > 0 && ` · ${p.practices.map((c) => c.name).join(", ")}`}
                  </span>
                </span>
                {on && <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-primary">Deschis</span>}
              </a>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export default async function PatientPortalPage({
  searchParams,
}: {
  searchParams: Promise<{ pacient?: string }>;
}) {
  const { pacient } = await searchParams;
  const [record, family, portability] = await Promise.all([
    getPortalRecord(pacient),
    getPortalFamily(),
    // Dark until the portability gate completes (PORTABILITY_ENABLED).
    getPortabilityView().catch(() => null),
  ]);

  if (!record) {
    // Several patients of a cabinet on this phone or email (a family): the
    // portal asks who is signing in before it opens a record (spec #1, D13).
    const state = await getPortalLinkState();
    return (
      <div className="flex flex-1 items-center justify-center">
        <div className="grid w-full max-w-md gap-3 border border-border-muted bg-card p-8 text-center">
          <h1 className="font-sans text-lg font-bold">Portal pacient</h1>
          {state === "ask" || state === "retry" ? (
            <>
              <p className="text-sm text-muted-foreground">
                Pe acest număr de telefon sau email sunt mai mulți pacienți. Spuneți-ne cine
                sunteți, ca să vă deschidem fișa dumneavoastră, nu a altui membru al familiei.
              </p>
              <PortalIdentityForm afterFailure={state === "retry"} />
            </>
          ) : state === "contact" ? (
            <p role="status" className="text-sm text-muted-foreground">
              {CONTACT_MESSAGE}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Nu am găsit o fișă medicală asociată contului dumneavoastră.
              Fișa se leagă automat de adresa de email sau numărul de telefon
              verificat, folosit la programare — dacă ați folosit alte date de
              contact, contactați cabinetul.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Portal pacient
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            {record.patientName}
          </h1>
          {record.relation === "care" && (
            <p className="text-sm text-muted-foreground">În grija dumneavoastră</p>
          )}
        </header>

        {family.length > 1 && <Family people={family} current={record.patientId} />}

        {portability && record.relation === "self" && <PortabilityCard view={portability} />}

        <Section title={record.relation === "self" ? "Vizitele dumneavoastră" : "Vizite"}>
          {record.visits.length === 0 ? (
            <Empty text="Nicio vizită documentată încă." />
          ) : (
            record.visits.map((v) => (
              <article
                key={v.visitId}
                className="grid gap-2 border border-border-muted bg-card p-6"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{fmtDate(v.date)}</span>
                  <span className="text-sm text-muted-foreground">
                    {v.physicianName} · {v.practiceName}
                  </span>
                </div>
                {v.summary ? (
                  <p className="whitespace-pre-wrap text-sm text-foreground">
                    {v.summary}
                  </p>
                ) : (
                  <p className="text-sm text-faint">
                    Rezumatul vizitei nu este încă disponibil.
                  </p>
                )}
              </article>
            ))
          )}
        </Section>

        <Section title="Rețete">
          {record.prescriptions.length === 0 ? (
            <Empty text="Nicio rețetă emisă încă." />
          ) : (
            record.prescriptions.map((p) => (
              <article
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 border border-border-muted bg-card p-6"
              >
                <div className="grid gap-1">
                  <span className="font-medium">{fmtDate(p.date)}</span>
                  <span className="text-sm text-muted-foreground">
                    {p.lines.map((l) => l.drug).join(", ") || "—"} ·{" "}
                    {p.practiceName}
                  </span>
                </div>
                <a
                  href={`/portal/prescriptions/${p.id}/pdf${record.relation === "care" ? `?pacient=${record.patientId}` : ""}`}
                  target="_blank"
                  rel="noopener"
                  className="border border-border px-4 py-2 text-sm font-medium hover:bg-primary hover:text-white"
                >
                  Descarcă PDF
                </a>
              </article>
            ))
          )}
        </Section>

        <Section title="Consimțăminte">
          {record.consents.length === 0 ? (
            <Empty text="Niciun consimțământ înregistrat." />
          ) : (
            <ul className="grid gap-2">
              {record.consents.map((c, i) => (
                <li
                  key={i}
                  className="flex flex-wrap items-baseline justify-between gap-2 border border-border-muted bg-card px-6 py-4"
                >
                  <span className="text-sm">
                    {CONSENT_LABELS[c.kind] ?? c.kind}
                    <span className="text-muted-foreground">
                      {" "}
                      · {c.practiceName}
                    </span>
                  </span>
                  {c.revokedAt ? (
                    <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-warning">
                      Revocat {fmtDate(c.revokedAt)}
                    </span>
                  ) : (
                    <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-success">
                      Activ din {fmtDate(c.grantedAt)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>
    </div>
  );
}
