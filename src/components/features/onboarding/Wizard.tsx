"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import {
  FormsStep,
  type OnboardingTemplate,
} from "@/components/features/onboarding/FormsStep";
import {
  OperationalStep,
  type OperationalData,
} from "@/components/features/onboarding/OperationalStep";
import { Stepper } from "@/components/features/onboarding/Stepper";
import { NMButton } from "@/components/nm/button";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { SPECIALTIES, type SpecialtyValue } from "@/features/onboarding/specialties";
import {
  advanceOnboarding,
  inviteTeamMember,
  saveAccountStep,
} from "@/features/onboarding/server/actions";
import type { OnboardingState } from "@/features/onboarding/steps";
import { notify } from "@/lib/toast";

// Onboarding wizard (TASK-025, FR-001): one step per screen, resumable —
// the server-rendered `state` IS the resume point; every advance persists
// before the UI moves on. Forms (TASK-026) and operational (TASK-027)
// steps are placeholders until their tasks land.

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
  admin: "Administrator",
};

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
    if (pending) return;
    setPending(true);
    try {
      const result = await saveAccountStep({ name, specialty });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Datele cabinetului au fost salvate.");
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
      <div>
        <NMButton type="submit" disabled={pending || !name.trim()}>
          {pending ? "Se salvează…" : "Continuă"}
        </NMButton>
      </div>
    </form>
  );
}

function TeamStep({
  team,
  physicianCount,
  onDone,
}: {
  team: TeamMember[];
  physicianCount: number;
  onDone: () => void;
}) {
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<"physician" | "assistant" | "admin">(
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

      <div className="border-t border-border-muted pt-4">
        <NMButton type="button" disabled={pending} onClick={onDone}>
          Continuă
        </NMButton>
        <p className="mt-2 font-mono text-xs text-faint">
          Cabinet individual? Continuați fără invitații.
        </p>
      </div>
    </div>
  );
}

// Placeholder until its task lands (026 forms / 027 operational).
function StubStep({ note, onDone }: { note: string; onDone: () => void }) {
  const [pending, setPending] = React.useState(false);
  return (
    <div className="grid max-w-md gap-4">
      <p className="border border-dashed border-border-muted p-6 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
        {note}
      </p>
      <div>
        <NMButton
          type="button"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            onDone();
          }}
        >
          Continuă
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
  clinicalTemplates,
  operational,
}: {
  initialState: OnboardingState;
  practice: { name: string; specialty: string };
  team: TeamMember[];
  physicianCount: number;
  clinicalTemplates: OnboardingTemplate[];
  operational: OperationalData | null;
}) {
  const router = useRouter();
  const [state, setState] = React.useState<OnboardingState>(initialState);

  async function advance(to: OnboardingState) {
    const result = await advanceOnboarding({ to });
    if (!result.ok) {
      notify.error(result.error.message);
      return;
    }
    setState(result.data.state);
    router.refresh();
  }

  return (
    <div className="grid gap-8">
      <header className="grid gap-4">
        <h1 className="font-sans text-2xl font-bold tracking-tight">
          Configurarea cabinetului
        </h1>
        <Stepper state={state} />
      </header>

      {state === "created" && (
        <AccountStep
          initialName={practice.name}
          initialSpecialty={practice.specialty}
          onDone={() => {
            setState("team");
            router.refresh();
          }}
        />
      )}

      {state === "team" && (
        <TeamStep
          team={team}
          physicianCount={physicianCount}
          onDone={() => void advance("forms")}
        />
      )}

      {state === "forms" && (
        <FormsStep
          templates={clinicalTemplates}
          onDone={() => void advance("operational")}
        />
      )}

      {state === "operational" &&
        (operational ? (
          <OperationalStep
            data={operational}
            onDone={() => {
              setState("active");
              router.refresh();
            }}
          />
        ) : (
          <StubStep
            note="Datele operaționale nu au putut fi încărcate — reîncărcați pagina."
            onDone={() => router.refresh()}
          />
        ))}

      {state === "active" && (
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
      )}
    </div>
  );
}
