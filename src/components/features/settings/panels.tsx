import type { FormDispatchSettings } from "@/features/onboarding/dispatch-settings";
import { DemoCallCard } from "@/components/features/demo/DemoCallCard";
import { OnlineBookingCard } from "@/components/features/reception/OnlineBookingCard";
import { SelfServiceWindowCard } from "@/components/features/reception/SelfServiceWindowCard";
import { LateArrivalCard } from "@/components/features/reception/LateArrivalCard";
import { AssistantConfigForm } from "@/features/assistant/components/AssistantConfigForm";
import { BillingPanel } from "@/components/features/billing/BillingPanel";
import { InvoiceTable } from "@/components/features/billing/InvoiceTable";
import { KioskDevicesCard } from "@/components/features/kiosk/KioskDevicesCard";
import { FormDispatchCard } from "@/components/features/reception/FormDispatchCard";
import { PriceListCard } from "@/components/features/reception/PriceListCard";
import { TriageKeywordsCard } from "@/components/features/reception/TriageKeywordsCard";
import { ReceptionPanel } from "@/components/features/reception/ReceptionPanel";
import type { getMyAssistantConfig } from "@/features/assistant/server/configActions";
import type { getBillingSnapshot } from "@/features/billing/server/actions";
import type {
  getInvoices,
  getUnbilledVisits,
} from "@/features/billing/server/invoiceActions";
import type { getTriageSettings } from "@/features/reception/server/actions";
import { formatAppTime } from "@/lib/datetime";

// The four Setări panels, factored out of their routes so the tabbed hub at
// /settings and the standalone /settings/<name> pages render the SAME markup.
//
// The standalone routes still exist and still own their own guards: Stripe
// returns to /settings/billing?checkout=… and invoice PDFs live under
// /settings/invoicing/[id]/pdf, so those URLs cannot become redirects.
//
// Panels carry their explanatory copy but NOT a heading — the tab (or the
// route's own header) names them.

// Data shapes come from the actions themselves, so a change to a payload is a
// type error here rather than a runtime surprise.
type AssistantConfig = NonNullable<
  Awaited<ReturnType<typeof getMyAssistantConfig>>
>;
type BillingSnapshot = NonNullable<
  Awaited<ReturnType<typeof getBillingSnapshot>>
>;
type Triage = NonNullable<Awaited<ReturnType<typeof getTriageSettings>>>;
type Invoices = Extract<Awaited<ReturnType<typeof getInvoices>>, { ok: true }>;
// Only the success arm is described precisely; every failure is just "not ok"
// here, since the panel renders nothing for it either way.
type Unbilled =
  | Extract<Awaited<ReturnType<typeof getUnbilledVisits>>, { ok: true }>
  | { ok: false };

export function AssistantSettings({ config }: { config: AssistantConfig }) {
  return (
    <div className="grid h-full max-w-3xl content-start gap-6 overflow-y-auto">
      <p className="text-sm text-muted-foreground">
        Întrebați-vă asistentul despre programul, pacienții și facturile
        dumneavoastră — prin text sau voce. Configurarea este personală.
      </p>
      {/* The voice picker lives INSIDE this form (moved here from Profil ›
          Preferințe) — one Salvează persists every assistant setting. */}
      <AssistantConfigForm initial={config} />
    </div>
  );
}

// Reception (number, carrier, forwarding codes, voice) with the urgency
// keyword list beside it. Moved out of Organizație: it configures how the
// practice ANSWERS, which is a setting, not a fact about the organisation.
//
// Two columns because the two halves are read differently — the left is a
// form you fill in once and save; the right is a live list you scan and edit
// item by item. Stacking them would bury the keywords below a long form.
export function ReceptionSettings({
  triage,
  dispatch,
}: {
  triage: Triage | null;
  dispatch: FormDispatchSettings | null;
}) {
  return (
    // Both columns are full height; each scrolls independently so a long
    // keyword list never pushes the reception form off screen.
    <div className="grid h-full min-h-0 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* The panel fetches and gates itself. */}
      <div className="min-h-0 overflow-y-auto pr-1">
        {/* Demo only — renders nothing in the real app. */}
        <DemoCallCard />
        <ReceptionPanel />
      </div>
      <div className="grid min-h-0 gap-8 overflow-y-auto pr-1">
        {triage && (
          <TriageKeywordsCard
            seeded={triage.seeded}
            extraKeywords={triage.extraKeywords}
          />
        )}
        {/* Which forms reach the patient, and when. Sits beside the triage
            keywords because both answer "what does reception send in our
            name" — the left column is the cabinet's own phone setup. */}
        {dispatch && <FormDispatchCard initial={dispatch} />}
        {/* What the assistant may say about money — self-gating (renders
            only for admins, like the kiosk card below). */}
        {/* How close to the appointment patients may still change it
            themselves — the assistant enforces it server-side. */}
        <SelfServiceWindowCard />
        {/* Which visit types the patient portal books alone (#87). */}
        <OnlineBookingCard />
        {/* Patients who call to say they are late. */}
        <LateArrivalCard />
        <PriceListCard />
        {/* The in-office half of the same story: what the patient could not
            complete online, they complete on one of these. */}
        <KioskDevicesCard canManage={dispatch !== null} />
      </div>
    </div>
  );
}

export function BillingSettings({ snapshot }: { snapshot: BillingSnapshot }) {
  return (
    <div className="grid h-full max-w-3xl content-start gap-6 overflow-y-auto">
      <p className="text-sm text-muted-foreground">
        Planul de bază include locul medicului titular; fiecare medic
        suplimentar se adaugă automat ca loc pe abonament.
      </p>
      <BillingPanel snapshot={snapshot} />
    </div>
  );
}

export function InvoicingSettings({
  invoices,
  unbilled,
}: {
  invoices: Invoices;
  unbilled: Unbilled;
}) {
  return (
    <div className="grid h-full max-w-4xl content-start gap-6 overflow-y-auto">
      <p className="text-sm text-muted-foreground">
        Facturile se generează automat din vizitele confirmate. Le puteți emite,
        anula sau descărca în PDF.
      </p>

      {/* TASK-092 — documented-vs-billed, alert-only: the list points at
          visits, it never creates invoices. */}
      {unbilled.ok && unbilled.visits.length > 0 && (
        <section className="grid gap-2 border border-warning bg-warning/10 p-6">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-warning">
            Vizite confirmate fără factură ({unbilled.visits.length})
          </h2>
          <p className="text-sm text-muted-foreground">
            Semnal informativ — nimic nu se facturează automat. Cauze frecvente:
            tip de vizită fără preț sau consultație fără programare.
          </p>
          <ul className="grid gap-1">
            {unbilled.visits.slice(0, 10).map((v) => (
              <li
                key={v.visitId}
                className="flex flex-wrap justify-between gap-2 text-sm"
              >
                <span>
                  {v.patientName} · {v.physicianName}
                  {v.visitTypeName
                    ? ` · ${v.visitTypeName}`
                    : " · fără programare"}
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {formatAppTime(v.confirmedAt, "d MMM yyyy")}
                </span>
              </li>
            ))}
          </ul>
          {unbilled.visits.length > 10 && (
            <p className="text-xs text-faint">
              … și încă {unbilled.visits.length - 10}.
            </p>
          )}
        </section>
      )}

      <InvoiceTable invoices={invoices.invoices} />
    </div>
  );
}
