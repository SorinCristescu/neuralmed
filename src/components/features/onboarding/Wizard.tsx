"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus } from "lucide-react";

import {
  BillingStep,
  type BillingStepTier,
} from "@/components/features/onboarding/BillingStep";
import {
  OperationalStep,
  type OperationalData,
} from "@/components/features/onboarding/OperationalStep";
import { Stepper } from "@/components/features/onboarding/Stepper";
import { NMButton } from "@/components/nm/button";
import { NMCombobox } from "@/components/nm/combobox";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import { NMPhoneInput } from "@/components/nm/phone-input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { CITIES, isValidRoPhone } from "@/features/platform/demoSchema";
import { SPECIALTIES, type SpecialtyValue } from "@/features/onboarding/specialties";
import {
  advanceOnboarding,
  inviteTeamMember,
  saveAccountStep,
  saveContactStep,
} from "@/features/onboarding/server/actions";
import type { OnboardingState } from "@/features/onboarding/steps";
import { notify } from "@/lib/toast";

// Onboarding wizard (TASK-025, FR-001): five steps —
//   Date cabinet → Adresă și contact → Echipă → Program și servicii →
//   Abonament și plată.
// The server `onboarding_state` tracks the FURTHEST step reached (resume
// point); the admin navigates Back/Next freely among reached steps, each
// step persists its own data as it's left, and "Creează cabinetul" on the
// last step confirms the card with Stripe; the cabinet becomes active once
// Stripe starts the subscription (docs/plans/stripe-onboarding.md).

type TeamMember = {
  id: string;
  displayName: string;
  clinicalRole: string;
  isAdmin: boolean;
  specialty: string | null;
};

const ROLE_LABELS: Record<string, string> = {
  physician: "Medic",
  assistant: "Asistent",
  receptionist: "Recepționer",
  admin: "Administrator",
};

// The five navigable steps, in order (excludes the terminal "active").
const FLOW = ["created", "contact", "team", "operational", "billing"] as const;
type FlowStep = (typeof FLOW)[number];

function BackButton({ onBack }: { onBack?: () => void }) {
  if (!onBack) return null;
  return (
    <NMButton type="button" variant="ghost" size="sm" onClick={onBack}>
      <ArrowLeft aria-hidden /> Înapoi
    </NMButton>
  );
}

function SpecialtySelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: SpecialtyValue;
  onChange: (v: SpecialtyValue) => void;
}) {
  return (
    <NMSelect value={value} onValueChange={(v) => onChange(v as SpecialtyValue)}>
      <NMSelectTrigger id={id} aria-label="Specialitate">
        <NMSelectValue />
      </NMSelectTrigger>
      <NMSelectContent>
        {SPECIALTIES.map((s) => (
          <NMSelectItem key={s.value} value={s.value}>
            {s.label}
          </NMSelectItem>
        ))}
      </NMSelectContent>
    </NMSelect>
  );
}

// ── Step 1 · Date cabinet ────────────────────────────────────────────────────

function AccountStep({
  initialName,
  initialSpecialty,
  onDone,
}: {
  initialName: string;
  initialSpecialty: string;
  onDone: () => void;
}) {
  const [name, setName] = React.useState(initialName);
  const [specialty, setSpecialty] = React.useState<SpecialtyValue>(
    (SPECIALTIES.find((s) => s.value === initialSpecialty)?.value ??
      "cardiologie") as SpecialtyValue,
  );
  const [pending, setPending] = React.useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pending || !name.trim()) return;
    setPending(true);
    try {
      const result = await saveAccountStep({ name, specialty });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      onDone();
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid max-w-md gap-4">
      <NMField label="Numele cabinetului" htmlFor="ob-name">
        <NMInput
          id="ob-name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </NMField>
      <div className="grid gap-2">
        <NMLabel htmlFor="ob-specialty">Specialitatea principală</NMLabel>
        <SpecialtySelect id="ob-specialty" value={specialty} onChange={setSpecialty} />
        <p className="font-mono text-xs text-faint">
          Devine specialitatea dumneavoastră ca medic — o puteți schimba
          ulterior, iar colegii invitați o aleg pe a lor.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <NMButton type="submit" disabled={pending || !name.trim()}>
          {pending ? "Se salvează…" : "Continuă"}
        </NMButton>
      </div>
    </form>
  );
}

// ── Step 2 · Adresă și contact ───────────────────────────────────────────────

function ContactStep({
  initialPhone,
  initialEmail,
  initialCity,
  initialAddress,
  onDone,
  onBack,
}: {
  initialPhone: string;
  initialEmail: string;
  initialCity: string;
  initialAddress: string;
  onDone: () => void;
  onBack: () => void;
}) {
  const [phone, setPhone] = React.useState(initialPhone);
  const [email, setEmail] = React.useState(initialEmail);
  const [city, setCity] = React.useState(initialCity);
  const [address, setAddress] = React.useState(initialAddress);
  const [pending, setPending] = React.useState(false);

  const canSubmit =
    isValidRoPhone(phone) &&
    /^\S+@\S+\.\S+$/.test(email) &&
    city.trim().length >= 2 &&
    address.trim().length >= 3;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pending || !canSubmit) return;
    setPending(true);
    try {
      const result = await saveContactStep({ phone, email, city, address });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      onDone();
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid max-w-md gap-4">
      <NMField label="Telefon" htmlFor="ob-phone">
        <NMPhoneInput id="ob-phone" value={phone} onChange={setPhone} />
      </NMField>
      <NMField label="Email" htmlFor="ob-email">
        <NMInput
          id="ob-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="cabinet@exemplu.ro"
        />
      </NMField>
      <NMField label="Oraș" htmlFor="ob-city">
        <NMCombobox
          id="ob-city"
          options={CITIES}
          value={city}
          onChange={setCity}
          placeholder="Selectați orașul"
          searchPlaceholder="Căutați orașul…"
        />
      </NMField>
      <NMField label="Adresa cabinetului" htmlFor="ob-address">
        <NMInput
          id="ob-address"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="ex.: Str. Exemplu 10"
        />
      </NMField>
      <div className="flex flex-wrap items-center gap-3">
        <BackButton onBack={onBack} />
        <NMButton type="submit" disabled={pending || !canSubmit}>
          {pending ? "Se salvează…" : "Continuă"}
        </NMButton>
      </div>
    </form>
  );
}

// ── Step 3 · Echipă ──────────────────────────────────────────────────────────

function TeamStep({
  team,
  physicianCount,
  onDone,
  onBack,
}: {
  team: TeamMember[];
  physicianCount: number;
  onDone: () => void;
  onBack: () => void;
}) {
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<
    "physician" | "assistant" | "receptionist" | "admin"
  >(
    "physician",
  );
  const [specialty, setSpecialty] = React.useState<SpecialtyValue>("cardiologie");
  const [invited, setInvited] = React.useState<string[]>([]);
  const [pending, setPending] = React.useState(false);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const result = await inviteTeamMember({
        email,
        role,
        ...(role === "physician" ? { specialty } : {}),
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success(`Invitație trimisă la ${email}.`);
      setInvited((list) => [...list, `${email} · ${ROLE_LABELS[role]}`]);
      setEmail("");
    } finally {
      setPending(false);
    }
  }

  // Billing preview per FR-031: base seat = owner; each additional
  // onboarded physician adds a seat.
  const extraSeats = Math.max(0, physicianCount - 1);

  return (
    <div className="grid max-w-md gap-6">
      <div className="grid gap-2">
        <NMLabel>Echipa actuală</NMLabel>
        <ul className="grid gap-1">
          {team.map((m) => (
            <li key={m.id} className="font-mono text-sm">
              {m.displayName}
              <span className="text-muted-foreground">
                {" "}
                · {m.isAdmin ? "Administrator" : (ROLE_LABELS[m.clinicalRole] ?? m.clinicalRole)}
                {m.specialty
                  ? ` · ${SPECIALTIES.find((s) => s.value === m.specialty)?.label ?? m.specialty}`
                  : ""}
              </span>
            </li>
          ))}
          {invited.map((line) => (
            <li key={line} className="font-mono text-sm text-muted-foreground">
              {line} <span className="text-faint">(invitat)</span>
            </li>
          ))}
        </ul>
        <p className="font-mono text-xs text-faint">
          Abonament: locul medicului titular este inclus
          {extraSeats > 0
            ? `; +${extraSeats} loc(uri) suplimentar(e) pe măsură ce medicii invitați se alătură.`
            : "; medicii invitați adaugă câte un loc când finalizează alăturarea."}
        </p>
      </div>

      <form onSubmit={handleInvite} className="grid gap-3 border-t border-border-muted pt-4">
        <NMLabel>Invită un coleg (opțional)</NMLabel>
        <NMField label="Email" htmlFor="ob-invite-email">
          <NMInput
            id="ob-invite-email"
            type="email"
            placeholder="coleg@cabinet.ro"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </NMField>
        <div className="grid gap-2">
          <NMLabel htmlFor="ob-invite-role">Rol</NMLabel>
          <NMSelect value={role} onValueChange={(v) => setRole(v as typeof role)}>
            <NMSelectTrigger id="ob-invite-role" aria-label="Rol">
              <NMSelectValue />
            </NMSelectTrigger>
            <NMSelectContent>
              <NMSelectItem value="physician">Medic</NMSelectItem>
              <NMSelectItem value="assistant">Asistent</NMSelectItem>
              <NMSelectItem value="receptionist">Recepționer</NMSelectItem>
              <NMSelectItem value="admin">Administrator</NMSelectItem>
            </NMSelectContent>
          </NMSelect>
        </div>
        {role === "physician" && (
          <div className="grid gap-2">
            <NMLabel htmlFor="ob-invite-specialty">Specialitatea medicului</NMLabel>
            <SpecialtySelect
              id="ob-invite-specialty"
              value={specialty}
              onChange={setSpecialty}
            />
          </div>
        )}
        <div>
          <NMButton type="submit" variant="ghost" size="sm" disabled={pending || !email}>
            <Plus aria-hidden /> Trimite invitația
          </NMButton>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-3 border-t border-border-muted pt-4">
        <BackButton onBack={onBack} />
        <NMButton type="button" disabled={pending} onClick={onDone}>
          Continuă
        </NMButton>
      </div>
      <p className="-mt-3 font-mono text-xs text-faint">
        Cabinet individual? Continuați fără invitații.
      </p>
    </div>
  );
}

// Fallback when operational data can't be loaded (keeps the wizard usable).
function StubStep({ note, onDone }: { note: string; onDone: () => void }) {
  return (
    <div className="grid max-w-md gap-4">
      <p className="border border-dashed border-border-muted p-6 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
        {note}
      </p>
      <div>
        <NMButton type="button" onClick={onDone}>
          Reîncarcă
        </NMButton>
      </div>
    </div>
  );
}

export function Wizard({
  initialState,
  practice,
  team,
  physicianCount,
  operational,
  billing,
}: {
  initialState: OnboardingState;
  practice: {
    name: string;
    specialty: string;
    phone: string;
    email: string;
    city: string;
    address: string;
  };
  team: TeamMember[];
  physicianCount: number;
  operational: OperationalData | null;
  billing: {
    tiers: BillingStepTier[];
    additionalSeats: number;
    configured: boolean;
    error: string | null;
  } | null;
}) {
  const router = useRouter();
  // Furthest step reached (server truth); the view is where the admin is
  // looking right now (can be anywhere ≤ frontier).
  const [maxState, setMaxState] = React.useState<OnboardingState>(initialState);
  const [view, setView] = React.useState<FlowStep>(
    initialState === "active" ? "billing" : (initialState as FlowStep),
  );
  const [done, setDone] = React.useState(initialState === "active");

  const viewIdx = FLOW.indexOf(view);

  function back() {
    if (viewIdx > 0) setView(FLOW[viewIdx - 1]);
  }

  // Called after a step's own save succeeds. Advance the server frontier only
  // when standing at it; otherwise just reveal the next already-reached step.
  async function forward() {
    const next = FLOW[viewIdx + 1];
    if (!next) return;
    if (view === maxState) {
      const result = await advanceOnboarding({ to: next });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      setMaxState(next);
    }
    setView(next);
    router.refresh();
  }

  // "Program și servicii" done: on to the card step, or straight to active
  // where there is no card step (billing not configured outside production).
  function afterOperational(state: "billing" | "active") {
    if (state === "active") return finish();
    setMaxState("billing");
    setView("billing");
    router.refresh();
  }

  // Cabinet activated.
  function finish() {
    setMaxState("active");
    setDone(true);
    router.refresh();
  }

  if (done) {
    return (
      <div className="grid gap-8">
        <header className="grid gap-4">
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            Configurarea cabinetului
          </h1>
        </header>
        <div className="grid max-w-md gap-4">
          <p className="border border-border-muted bg-success-soft p-4 font-mono text-sm text-foreground">
            ✓ Cabinetul este activ. Bine ați venit!
          </p>
          <div>
            <NMButton type="button" onClick={() => router.push("/dashboard")}>
              Mergi la panou
            </NMButton>
          </div>
          <Link
            href="/forms"
            className="font-mono text-xs uppercase tracking-[0.04em] text-primary underline-offset-4 hover:underline"
          >
            Sau începeți cu formularele →
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-8">
      <header className="grid gap-4">
        <h1 className="font-sans text-2xl font-bold tracking-tight">
          Configurarea cabinetului
        </h1>
        <Stepper state={view} />
      </header>

      {view === "created" && (
        <AccountStep
          initialName={practice.name}
          initialSpecialty={practice.specialty}
          onDone={() => void forward()}
        />
      )}

      {view === "contact" && (
        <ContactStep
          initialPhone={practice.phone}
          initialEmail={practice.email}
          initialCity={practice.city}
          initialAddress={practice.address}
          onDone={() => void forward()}
          onBack={back}
        />
      )}

      {view === "team" && (
        <TeamStep
          team={team}
          physicianCount={physicianCount}
          onDone={() => void forward()}
          onBack={back}
        />
      )}

      {view === "operational" &&
        (operational ? (
          <OperationalStep
            data={operational}
            onDone={afterOperational}
            onBack={back}
          />
        ) : (
          <StubStep
            note="Datele operaționale nu au putut fi încărcate — reîncărcați pagina."
            onDone={() => router.refresh()}
          />
        ))}

      {view === "billing" &&
        (billing ? (
          <BillingStep
            tiers={billing.tiers}
            additionalSeats={billing.additionalSeats}
            configured={billing.configured}
            initialError={billing.error}
            onBack={back}
          />
        ) : (
          <StubStep
            note="Planurile nu au putut fi încărcate — reîncărcați pagina."
            onDone={() => router.refresh()}
          />
        ))}
    </div>
  );
}
