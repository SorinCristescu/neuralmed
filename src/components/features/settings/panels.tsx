import type { FormDispatchSettings } from "@/features/onboarding/dispatch-settings";
import { AssistantConfigForm } from "@/features/assistant/components/AssistantConfigForm";
import { BillingPanel } from "@/components/features/billing/BillingPanel";
import { ReceptionSubtabs } from "@/components/features/reception/ReceptionSubtabs";
import type { getMyAssistantConfig } from "@/features/assistant/server/configActions";
import type { getBillingSnapshot } from "@/features/billing/server/actions";
import type { getTriageSettings } from "@/features/reception/server/actions";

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

// Organizație › Recepție: one subject per subtab (7.8) — ReceptionSubtabs.
export function ReceptionSettings({
  isAdmin,
  triage,
  dispatch,
}: {
  isAdmin: boolean | null;
  triage: Triage | null;
  dispatch: FormDispatchSettings | null;
}) {
  return <ReceptionSubtabs isAdmin={isAdmin} triage={triage} dispatch={dispatch} />;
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
