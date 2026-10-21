import type { AllergyForPrescribing } from "@/features/patients/server/allergies";
import { insuredCategoryLabel } from "@/features/forms/cnas-insured-categories";
import type { MedicalRecord } from "@/features/patients/server/medical-record";
import type { PreVisitBrief } from "@/features/scribe/server/brief";
import { formatAppTime } from "@/lib/datetime";

// Fișa medicală + Tratamente panels for the patient record. Both read the
// SAME source as the pre-visit brief — the physician's own CONFIRMED notes —
// so nothing here is a draft, an AI suggestion, or another physician's
// content. Server components; no client JS.

function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
      {children}
    </p>
  );
}

const SEX_LABEL: Record<string, string> = {
  M: "Masculin",
  F: "Feminin",
  unspecified: "Nespecificat",
};
const ID_DOC_LABEL: Record<string, string> = { CI: "CI", passport: "Pașaport", other: "Alt act" };
const ALLERGEN_TYPE_LABEL: Record<string, string> = {
  medication: "medicament",
  substance: "substanță",
  food: "aliment",
  environmental: "mediu",
  other: "altele",
};
const SEVERITY_LABEL: Record<string, string> = {
  anaphylaxis: "anafilaxie",
  severe: "severă",
  moderate: "moderată",
  mild: "ușoară",
};
// Romanian anamnesis order: heredo-collateral first, then the patient's own.
const HISTORY_SECTIONS = [
  { key: "family", label: "Antecedente heredo-colaterale" },
  { key: "personal_pathological", label: "Antecedente personale patologice" },
  { key: "personal_physiological", label: "Antecedente personale fiziologice" },
  { key: "surgical", label: "Intervenții chirurgicale" },
  { key: "risk_factor", label: "Factori de risc" },
  { key: "immunisation", label: "Imunizări" },
] as const;

const day = (d: string | null) => (d ? formatAppTime(d, "d MMM yyyy") : null);

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
      {children}
    </h2>
  );
}

function None({ children }: { children: React.ReactNode }) {
  return (
    <p className="border border-dashed border-border-muted p-4 font-mono text-xs uppercase tracking-[0.04em] text-faint">
      {children}
    </p>
  );
}

// A past entry under a current list: lighter, and never mixed into it.
function PastList({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5 bg-card p-4">
      <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">{title}</p>
      <ul className="grid gap-1 text-sm text-muted-foreground">{children}</ul>
    </div>
  );
}

function Datum({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">{label}</dt>
      <dd className="font-mono text-sm text-foreground">{value ?? "—"}</dd>
    </div>
  );
}

// The cumulative record — identity, insurance, allergies, anamnesis, current
// medication, supplements — above the visit-by-visit diagnoses. History and
// medication are confirmed rows only (medical-record.ts); allergies include
// unconfirmed declarations, visibly marked, because they are a safety signal.
export function CumulativeRecordPanel({
  record,
  allergies,
}: {
  record: MedicalRecord;
  allergies: AllergyForPrescribing[];
}) {
  const { identity, insurance } = record;
  const idDoc =
    identity.idDocNumber &&
    `${ID_DOC_LABEL[identity.idDocType ?? ""] ?? identity.idDocType ?? ""} ${identity.idDocNumber}`.trim();
  const validity =
    insurance && (insurance.validFrom || insurance.validTo)
      ? `${day(insurance.validFrom) ?? "—"} – ${day(insurance.validTo) ?? "prezent"}`
      : null;

  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <SectionTitle>Date de identificare și asigurare</SectionTitle>
        <dl className="grid grid-cols-2 gap-x-8 gap-y-3 border border-border-muted bg-card p-4 md:grid-cols-4">
          <Datum label="Sex" value={identity.sex ? (SEX_LABEL[identity.sex] ?? identity.sex) : null} />
          <Datum label="Cetățenie" value={identity.citizenship} />
          <Datum label="Act de identitate" value={idDoc || null} />
          <Datum label="Cod intern" value={identity.internalCode} />
          <div className="col-span-2 min-w-0">
            <Datum label="Adresă" value={identity.address} />
          </div>
          <Datum label="Medic de familie" value={identity.familyDoctor} />
          <Datum label="În evidență din" value={day(identity.firstSeenAt)} />
          <Datum
            label="Asigurat"
            value={insurance ? (insurance.insured ? "Da" : "Nu") : null}
          />
          <Datum label="Casa de asigurări" value={insurance?.houseCode ?? null} />
          <Datum label="Categorie" value={insuredCategoryLabel(insurance?.category)} />
          <Datum label="Scutire" value={insurance?.exemptionBasis ?? null} />
          <Datum label="Valabilitate" value={validity} />
          <div className="col-span-2 min-w-0 md:col-span-3">
            <Datum
              label="Verificat"
              value={
                insurance?.verifiedAt
                  ? `${day(insurance.verifiedAt)}${insurance.verifiedSource ? ` · ${insurance.verifiedSource}` : ""}`
                  : null
              }
            />
          </div>
        </dl>
      </section>

      <section className="grid gap-2">
        <SectionTitle>Alergii ({allergies.length})</SectionTitle>
        {allergies.length === 0 && record.refutedAllergies.length === 0 ? (
          <None>Nicio alergie cunoscută înregistrată.</None>
        ) : (
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {allergies.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 bg-card p-4 text-sm">
                <span className="font-medium">{a.allergenText}</span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {ALLERGEN_TYPE_LABEL[a.allergenType] ?? a.allergenType}
                  {a.severity && ` · ${SEVERITY_LABEL[a.severity] ?? a.severity}`}
                </span>
                {a.reactionText && (
                  <span className="font-mono text-[11px] text-muted-foreground">· {a.reactionText}</span>
                )}
                {!a.confirmed && (
                  <span className="border border-dashed border-border px-1.5 font-mono text-[10px] uppercase tracking-[0.04em] text-muted-foreground">
                    declarat de pacient, neconfirmat
                  </span>
                )}
              </li>
            ))}
            {record.refutedAllergies.length > 0 && (
              <li className="contents">
                <PastList title="Infirmate de medic — nu se semnalează la prescriere">
                  {record.refutedAllergies.map((a) => (
                    <li key={a.id}>
                      <span className="line-through">{a.allergenText}</span>
                      <span className="font-mono text-[11px]"> · {day(a.deactivatedAt)} · {a.reason}</span>
                    </li>
                  ))}
                </PastList>
              </li>
            )}
          </ul>
        )}
      </section>

      <section className="grid gap-2">
        <SectionTitle>Antecedente</SectionTitle>
        {record.history.length === 0 && record.resolvedHistory.length === 0 ? (
          <None>Niciun antecedent confirmat.</None>
        ) : (
          <div className="grid gap-px border border-border-muted bg-border-muted">
            {HISTORY_SECTIONS.map(({ key, label }) => {
              const items = record.history.filter((h) => h.category === key);
              if (items.length === 0) return null;
              return (
                <div key={key} className="grid gap-1.5 bg-card p-4">
                  <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">{label}</p>
                  <ul className="grid gap-1">
                    {items.map((h) => (
                      <li key={h.id} className="text-sm text-foreground">
                        {h.description}
                        {(h.icd10Code || h.onsetDate) && (
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {h.icd10Code && ` · ${h.icd10Code}`}
                            {h.onsetDate && ` · din ${day(h.onsetDate)}`}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            {record.resolvedHistory.length > 0 && (
              <PastList title="Afecțiuni vindecate / rezolvate">
                {record.resolvedHistory.map((h) => (
                  <li key={h.id}>
                    {h.description}
                    <span className="font-mono text-[11px]">
                      {h.icd10Code && ` · ${h.icd10Code}`}
                      {h.resolvedDate && ` · rezolvat ${day(h.resolvedDate)}`}
                    </span>
                  </li>
                ))}
              </PastList>
            )}
          </div>
        )}
      </section>

      <section className="grid gap-2">
        <SectionTitle>Medicație curentă ({record.medication.length})</SectionTitle>
        {record.medication.length === 0 && record.stoppedMedication.length === 0 ? (
          <None>Nicio medicație curentă confirmată.</None>
        ) : (
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {record.medication.map((m) => (
              <li key={m.id} className="grid gap-0.5 bg-card p-4">
                <p className="text-sm text-foreground">
                  <span className="font-medium">{m.name}</span>
                  {m.dci && <span className="font-mono text-[11px] text-muted-foreground"> · {m.dci}</span>}
                </p>
                <p className="font-mono text-[11px] text-muted-foreground">
                  {[m.dose, m.frequency, m.route, m.startedOn && `din ${day(m.startedOn)}`]
                    .filter(Boolean)
                    .join(" · ")}
                  {m.prescribedExternally && " · prescris în altă unitate"}
                </p>
              </li>
            ))}
            {record.stoppedMedication.length > 0 && (
              <li className="contents">
                <PastList title="Medicație oprită">
                  {record.stoppedMedication.map((m) => (
                    <li key={m.id}>
                      <span className="line-through">{m.name}</span>
                      <span className="font-mono text-[11px]">
                        {[m.dose, m.startedOn && day(m.startedOn), m.endedOn && `oprit ${day(m.endedOn)}`]
                          .filter(Boolean)
                          .map((x) => ` · ${x}`)
                          .join("")}
                        {m.prescribedExternally && " · prescris în altă unitate"}
                      </span>
                    </li>
                  ))}
                </PastList>
              </li>
            )}
          </ul>
        )}
      </section>

      <section className="grid gap-2">
        <SectionTitle>Suplimente ({record.supplements.length})</SectionTitle>
        {record.supplements.length === 0 && record.stoppedSupplements.length === 0 ? (
          <None>Niciun supliment declarat.</None>
        ) : (
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {record.supplements.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline gap-x-2 bg-card p-4 text-sm">
                <span className="font-medium">{s.name}</span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {[s.dose, s.startedOn && `din ${day(s.startedOn)}`].filter(Boolean).join(" · ")}
                  {s.source === "patient_declared" && " · declarat de pacient"}
                </span>
              </li>
            ))}
            {record.stoppedSupplements.length > 0 && (
              <li className="contents">
                <PastList title="Suplimente oprite">
                  {record.stoppedSupplements.map((s) => (
                    <li key={s.id}>
                      <span className="line-through">{s.name}</span>
                      <span className="font-mono text-[11px]">
                        {[s.dose, s.endedOn && `oprit ${day(s.endedOn)}`]
                          .filter(Boolean)
                          .map((x) => ` · ${x}`)
                          .join("")}
                      </span>
                    </li>
                  ))}
                </PastList>
              </li>
            )}
          </ul>
        )}
      </section>
    </div>
  );
}

// Diagnoses and the reason-for-visit line, newest first — the clinical
// picture as it was actually signed off, visit by visit.
export function MedicalRecordPanel({ brief }: { brief: PreVisitBrief }) {
  const entries = brief.visits.filter(
    (v) => v.headline || v.diagnoses.length > 0,
  );
  if (entries.length === 0) {
    return (
      <EmptyState>
        Nimic confirmat încă — apare după prima notă confirmată.
      </EmptyState>
    );
  }
  return (
    <ul className="grid gap-px border border-border-muted bg-border-muted">
      {entries.map((v) => (
        <li key={v.confirmedAt} className="grid gap-1 bg-card p-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            {formatAppTime(v.confirmedAt, "d MMMM yyyy")}
          </p>
          {v.headline && <p className="text-sm text-foreground">{v.headline}</p>}
          {v.diagnoses.length > 0 && (
            <ul className="grid gap-0.5">
              {v.diagnoses.map((d) => (
                <li key={d.code} className="font-mono text-xs text-muted-foreground">
                  <span className="text-foreground">{d.code}</span> — {d.label}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

// Prescription lines, grouped by the visit that issued them. Kept per-visit
// rather than merged into one "current medication" list: nothing in a
// confirmed note says a line is still being taken, and a flat list would
// imply exactly that.
export function TreatmentsPanel({ brief }: { brief: PreVisitBrief }) {
  const entries = brief.visits.filter((v) => v.prescriptions.length > 0);
  if (entries.length === 0) {
    return <EmptyState>Niciun tratament prescris încă.</EmptyState>;
  }
  return (
    <ul className="grid gap-px border border-border-muted bg-border-muted">
      {entries.map((v) => (
        <li key={v.confirmedAt} className="grid gap-1 bg-card p-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            {formatAppTime(v.confirmedAt, "d MMMM yyyy")}
          </p>
          <ul className="grid gap-0.5">
            {v.prescriptions.map((p, i) => (
              <li key={i} className="font-mono text-sm text-foreground">
                {p.drug}
                {p.dose && (
                  <span className="text-muted-foreground"> · {p.dose}</span>
                )}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
