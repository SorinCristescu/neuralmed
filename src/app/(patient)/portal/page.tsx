import { PortalIdentityForm } from "@/components/features/portal/PortalIdentityForm";
import { CONTACT_MESSAGE } from "@/components/features/portal/portalLinkCopy";
import { getPortalLinkState, getPortalRecord } from "@/features/portal/server/actions";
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
  contact: "Contact prin WhatsApp/telefon",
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

export default async function PatientPortalPage() {
  const [record, portability] = await Promise.all([
    getPortalRecord(),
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
        </header>

        {portability && <PortabilityCard view={portability} />}

        <Section title="Vizitele dumneavoastră">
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
                  href={`/portal/prescriptions/${p.id}/pdf`}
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
