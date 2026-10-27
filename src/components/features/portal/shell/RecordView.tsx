import { CircleCheck, Download, FileText } from "lucide-react";

import type { PortalRecord } from "@/features/portal/server/actions";
import { formatAppTime } from "@/lib/datetime";

import { Empty, List, Row, Section } from "./pieces";

// A person's Fișa in the portal (#142): visits with their plain-language
// summary, the lab results a Medic confirmed and the documents the cabinet
// issued (#91), the Note de la medic (#92), prescriptions (PDF), consents,
// and for the account holder the declarations they made.
//
// Lab values are shown exactly as the lab printed them, with its reference
// range: the portal never judges a value normal or abnormal.

const CONSENT_LABELS: Record<string, string> = {
  audio_recording: "Înregistrare audio a consultațiilor",
  data_processing: "Prelucrarea datelor medicale",
  gdpr_health_data: "Prelucrarea datelor de sănătate",
  gdpr_contact: "Contact pentru controale",
  contact: "Contact prin telefon și email",
};

const day = (iso: string) => formatAppTime(iso, "d MMMM yyyy");
// A lab date is a calendar day (YYYY-MM-DD), not an instant: read at noon so no zone moves it.
const labDay = (d: string) => day(`${d}T12:00:00Z`);

type LabGroup = { key: string; date: string; lab: string; practiceName: string; results: PortalRecord["labs"] };

function groupLabs(labs: PortalRecord["labs"]): LabGroup[] {
  const groups = new Map<string, LabGroup>();
  for (const r of labs) {
    const key = `${r.collectedAt}|${r.lab}|${r.practiceName}`;
    const g = groups.get(key) ?? { key, date: r.collectedAt, lab: r.lab, practiceName: r.practiceName, results: [] };
    g.results.push(r);
    groups.set(key, g);
  }
  return [...groups.values()];
}

export function RecordView({ record }: { record: PortalRecord }) {
  const pdfQuery = record.relation === "care" ? `?pacient=${record.patientId}` : "";
  return (
    <div className="grid gap-6">
      <Section title="Vizite">
        {record.visits.length === 0 ? (
          <Empty>Nicio vizită documentată încă</Empty>
        ) : (
          <div className="grid gap-3">
            {record.visits.map((v) => (
              <article key={v.visitId} className="grid gap-2 rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:border-border lg:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="nmp-num font-sans text-base font-semibold">{day(v.date)}</span>
                  <span className="text-xs text-muted-foreground">
                    {v.physicianName} · {v.practiceName}
                  </span>
                </div>
                {v.summary ? (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed">{v.summary}</p>
                ) : (
                  <p className="text-sm text-muted-foreground">Rezumatul vizitei nu este încă disponibil.</p>
                )}
              </article>
            ))}
          </div>
        )}
      </Section>

      {record.notes.length > 0 && (
        <Section title="Note de la medic">
          <div className="grid gap-3" data-doc="note-medic-portal">
            {record.notes.map((n) => (
              <article key={n.id} className="grid gap-2 rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:border-border lg:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="nmp-num font-sans text-base font-semibold">{day(n.sentAt)}</span>
                  <span className="text-xs text-muted-foreground">
                    {n.physicianName} · {n.practiceName}
                  </span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{n.body}</p>
              </article>
            ))}
          </div>
        </Section>
      )}

      <Section title="Analize">
        {record.labs.length === 0 ? (
          <Empty>Niciun rezultat de analize încă</Empty>
        ) : (
          <div className="grid gap-3" data-doc="analize-portal">
            {groupLabs(record.labs).map((g) => (
              <article key={g.key} className="grid gap-3 rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:border-border lg:p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="nmp-num font-sans text-base font-semibold">{labDay(g.date)}</span>
                  <span className="text-xs text-muted-foreground">
                    {g.lab} · {g.practiceName}
                  </span>
                </div>
                <dl className="grid gap-px overflow-hidden rounded-[var(--r-card)] border border-border-muted bg-border-muted">
                  {g.results.map((r) => (
                    <div key={r.id} className="grid gap-0.5 bg-card px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline sm:gap-4">
                      <dt className="text-sm">{r.testName}</dt>
                      <dd className="grid gap-0.5 sm:text-right">
                        <span className="nmp-num font-mono text-sm font-medium">
                          {r.valueText}
                          {r.unit ? ` ${r.unit}` : ""}
                        </span>
                        {r.referenceRange && <span className="font-mono text-[11px] text-muted-foreground">Interval: {r.referenceRange}</span>}
                      </dd>
                    </div>
                  ))}
                </dl>
              </article>
            ))}
            <p className="px-1 text-xs leading-relaxed text-muted-foreground">
              Valorile și intervalele sunt cele din buletinul laboratorului. Apar după ce medicul le confirmă. Discutați rezultatele cu medicul dumneavoastră.
            </p>
          </div>
        )}
      </Section>

      <Section title="Documente">
        {record.documents.length === 0 ? (
          <Empty>Niciun document emis încă</Empty>
        ) : (
          <List>
            {record.documents.map((d) => (
              <div key={d.id} className="flex min-h-[52px] flex-wrap items-center gap-3 bg-card px-4 py-3" data-doc="documente-portal">
                <FileText aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="truncate text-sm font-medium">{d.title}</span>
                  <span className="nmp-num text-xs text-muted-foreground">
                    {day(d.issuedAt)} · {d.practiceName}
                  </span>
                </span>
                <a
                  href={`/portal/documente/${d.id}/pdf${pdfQuery}`}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex min-h-11 items-center gap-1.5 font-mono text-xs uppercase tracking-[0.04em] text-primary hover:underline"
                >
                  <Download aria-hidden className="size-4" /> PDF
                </a>
              </div>
            ))}
          </List>
        )}
      </Section>

      <Section title="Rețete">
        {record.prescriptions.length === 0 ? (
          <Empty>Nicio rețetă emisă încă</Empty>
        ) : (
          <List>
            {record.prescriptions.map((p) => (
              <div key={p.id} className="flex min-h-[52px] flex-wrap items-center gap-3 bg-card px-4 py-3">
                <FileText aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="truncate text-sm font-medium">{p.lines.map((l) => l.drug).join(", ") || "Rețetă"}</span>
                  <span className="nmp-num text-xs text-muted-foreground">
                    {day(p.date)} · {p.practiceName}
                  </span>
                </span>
                <a
                  href={`/portal/prescriptions/${p.id}/pdf${pdfQuery}`}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex min-h-11 items-center gap-1.5 font-mono text-xs uppercase tracking-[0.04em] text-primary hover:underline"
                >
                  <Download aria-hidden className="size-4" /> PDF
                </a>
              </div>
            ))}
          </List>
        )}
      </Section>

      <Section title="Consimțăminte">
        {record.consents.length === 0 ? (
          <Empty>Niciun consimțământ înregistrat</Empty>
        ) : (
          <List>
            {record.consents.map((c, i) => (
              <Row
                key={i}
                title={CONSENT_LABELS[c.kind] ?? c.kind}
                subtitle={`${c.practiceName} · ${c.revokedAt ? `revocat pe ${day(c.revokedAt)}` : `activ din ${day(c.grantedAt)}`}`}
                meta={
                  c.revokedAt ? (
                    <span className="text-warning">Revocat</span>
                  ) : (
                    <CircleCheck aria-label="Activ" className="size-4 text-success" />
                  )
                }
              />
            ))}
          </List>
        )}
      </Section>

      {record.relation === "self" && (
        <Section title="Ce ați declarat">
          <List>
            <Row title="Declarațiile mele" subtitle="Alergii, medicație și suplimente spuse medicului" href="/portal/declaratii" />
          </List>
        </Section>
      )}

    </div>
  );
}
