"use client";

import * as React from "react";

import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import { NMButton } from "@/components/nm/button";
import type { FormSchema } from "@/features/forms/schema";
import { submitInvitationForm, type SubmitFormState } from "@/features/onboarding/server/invitationActions";

// The patient's own list of outstanding forms, opened from a link in a message.
//
// One form at a time, on purpose: a consent is a thing you read and agree to,
// and stacking three of them into one scrolling page is how people tap through
// without reading. The list is the map; the form is the task.
//
// FormRenderer runs on its default surface="patient", which is the strict
// policy — a patient may declare a medication but never code a diagnosis.
//
// A minor's forms are filled by the Aparținător (#40): with `forChild` the
// page speaks to them and names the child.
//
// Two surfaces (#88): the e-mail link (`token`, its key is the credential) and
// the patient portal (`submit`, the account's own server action), embedded in
// the Programare's page.

export type InvitationForm = {
  assignmentId: string;
  templateName: string;
  isConsent: boolean;
  required: boolean;
  schema: FormSchema;
};

export type SubmitForm = (input: {
  assignmentId: string;
  values: Record<string, unknown>;
  guardianDeclared?: boolean;
}) => Promise<SubmitFormState>;

export function InvitationForms({
  token,
  submit,
  embedded = false,
  practiceName,
  forms,
  inOffice = [],
  forChild = null,
  guardianDeclaration = null,
}: {
  /** The e-mail link's key. */
  token?: string;
  /** The portal's server action, in place of the key. */
  submit?: SubmitForm;
  /** Inside a page with its own title: the headings step down a level. */
  embedded?: boolean;
  practiceName: string;
  forms: InvitationForm[];
  /** Signed only at the cabinet: listed, never fillable from a link. */
  inOffice?: string[];
  /** A minor (or a patient with an Aparținător): the child's first name. */
  forChild?: string | null;
  /** What the Aparținător ticks before signing a consent (#46). */
  guardianDeclaration?: string | null;
}) {
  const [done, setDone] = React.useState<string[]>([]);
  const [active, setActive] = React.useState<InvitationForm | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  // Ticked per consent: a fresh declaration for each one the Aparținător signs.
  const [declared, setDeclared] = React.useState(false);

  const remaining = forms.filter((f) => !done.includes(f.assignmentId));
  const Heading = embedded ? "h2" : "h1";
  const send: SubmitForm = submit ?? ((input) => submitInvitationForm({ token: token ?? "", ...input }));

  const atCabinet =
    inOffice.length > 0 ? (
      <div className="grid gap-1 border border-border-muted bg-surface p-4">
        <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">La cabinet</span>
        <p className="text-sm">
          {inOffice.join(", ")} se semnează la cabinet, înainte de consultație.
        </p>
      </div>
    ) : null;

  if (remaining.length === 0) {
    return (
      <div className="grid gap-4">
        <div className="grid gap-2">
          <Heading className="font-mono text-sm font-medium uppercase tracking-[0.04em]">Mulțumim</Heading>
          <p className="text-sm text-muted-foreground">
            {done.length > 0
              ? `Am primit ${done.length === 1 ? "formularul" : `cele ${done.length} formulare`}. `
              : ""}
            {inOffice.length > 0
              ? "Online nu mai aveți nimic de completat."
              : `Ați completat tot ce era necesar ${forChild ? `pentru ${forChild} ` : ""}înainte de consultație. Nu mai trebuie să faceți nimic.`}
          </p>
        </div>
        {atCabinet}
      </div>
    );
  }

  if (active) {
    const onSubmit = async (values: Record<string, unknown>) => {
      setError(null);
      setSaving(true);
      const result = await send({
        assignmentId: active.assignmentId,
        values,
        guardianDeclared: active.isConsent && guardianDeclaration ? declared : undefined,
      });
      setSaving(false);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setDone((prev) => [...prev, active.assignmentId]);
      setActive(null);
      setDeclared(false);
    };
    const needsDeclaration = active.isConsent && guardianDeclaration !== null;

    return (
      <div className="grid gap-5">
        <div className="grid gap-1">
          <Heading className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
            {active.templateName}
          </Heading>
          {active.isConsent && (
            <p className="text-xs text-muted-foreground">
              {forChild ? `Vă dați acordul, ca aparținător, pentru ${forChild}. ` : ""}
              Citiți textul înainte de a fi de acord. Vă puteți retrage acordul
              oricând, contactând cabinetul.
            </p>
          )}
        </div>
        {error && <p className="text-sm text-warning">{error}</p>}
        {needsDeclaration && (
          <label className="flex items-start gap-3 border border-border bg-surface p-4 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={declared}
              onChange={(e) => setDeclared(e.target.checked)}
            />
            <span>{guardianDeclaration}</span>
          </label>
        )}
        <FormRenderer
          schema={active.schema}
          onSubmit={onSubmit}
          submitLabel={active.isConsent ? "Sunt de acord" : "Trimite"}
          disabled={saving || (needsDeclaration && !declared)}
          idPrefix={active.assignmentId}
        />
        <button
          type="button"
          onClick={() => {
            setActive(null);
            setError(null);
            setDeclared(false);
          }}
          className="justify-self-start text-xs text-muted-foreground underline"
        >
          Înapoi la listă
        </button>
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      <div className="grid gap-1">
        <Heading className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
          {practiceName}
        </Heading>
        <p className="text-sm text-muted-foreground">
          {forChild
            ? `Completați, ca aparținător, ${remaining.length === 1 ? "formularul" : "formularele"} pentru ${forChild}, înainte de consultație.`
            : `Înainte de consultație, vă rugăm să completați ${remaining.length === 1 ? "formularul de mai jos" : "formularele de mai jos"}.`}
        </p>
      </div>

      <ul className="grid gap-3">
        {remaining.map((f) => (
          <li
            key={f.assignmentId}
            className="flex items-center justify-between gap-4 border border-border-muted bg-card p-4"
          >
            <div className="grid gap-1">
              <span className="text-sm">{f.templateName}</span>
              <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                {f.isConsent ? "Consimțământ" : "Formular"}
                {f.required ? " · obligatoriu" : ""}
              </span>
            </div>
            <NMButton size="sm" onClick={() => setActive(f)}>
              Completează
            </NMButton>
          </li>
        ))}
      </ul>

      {atCabinet}

      {done.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {done.length === 1
            ? "Un formular a fost trimis."
            : `${done.length} formulare au fost trimise.`}
        </p>
      )}
    </div>
  );
}
