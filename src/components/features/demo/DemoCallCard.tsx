"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import {
  getDemoCallSetup,
  setDemoCallerPhone,
  type DemoCallSetup,
} from "@/features/demo/server/actions";
import { receptionPhoneDisplay } from "@/features/reception/phone";
import { notify } from "@/lib/toast";

// Demo only (renders nothing elsewhere): how to try the phone receptionist.
// Every demo cabinet shares one number; the call lands in THIS cabinet when it
// comes from the phone saved here.

export function DemoCallCard() {
  const [setup, setSetup] = React.useState<DemoCallSetup | null>(null);
  const [phone, setPhone] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    getDemoCallSetup()
      .then((s) => {
        setSetup(s);
        setPhone(receptionPhoneDisplay(s?.callerPhone ?? null));
      })
      .catch(() => setSetup(null));
  }, []);

  if (!setup) return null;

  const saved = receptionPhoneDisplay(setup.callerPhone);
  const dirty = phone.trim() !== saved;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const result = await setDemoCallerPhone(phone);
      if (!result.ok) {
        notify.error(result.error);
        return;
      }
      setSetup((s) => (s ? { ...s, callerPhone: result.callerPhone } : s));
      setPhone(receptionPhoneDisplay(result.callerPhone));
      notify.success("Numărul a fost salvat. Puteți suna acum.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mb-8 grid gap-4 border border-border-muted bg-card p-6" data-doc="demo-apel">
      <div className="grid gap-1">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Testați recepția telefonică
        </h2>
        <p className="text-sm text-muted-foreground">
          Sunați la{" "}
          <Hint text="Sunați Recepția AI de pe acest dispozitiv">
            <a className="font-medium text-foreground underline" href={`tel:${setup.receptionNumber}`}>
              {receptionPhoneDisplay(setup.receptionNumber)}
            </a>
          </Hint>{" "}
          {saved ? (
            <>
              de pe numărul <span className="font-medium text-foreground">{saved}</span>. Asistentul
              răspunde în numele acestui cabinet, iar programarea apare în calendar.
            </>
          ) : (
            <>după ce salvați mai jos numărul de pe care sunați.</>
          )}
        </p>
      </div>
      <form onSubmit={save} className="flex items-end gap-2">
        <div className="grid flex-1 gap-1">
          <NMLabel htmlFor="demo-caller-phone">Numărul de pe care sunați</NMLabel>
          <NMInput
            id="demo-caller-phone"
            inputMode="tel"
            autoComplete="tel"
            placeholder="07xx xxx xxx"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
        <NMButton
          type="submit"
          disabled={!dirty || saving}
          hint="Recepția AI vă recunoaște apelurile de pe acest număr"
          disabledHint={saving ? "Se salvează…" : "Scrieți întâi numărul de pe care sunați"}
        >
          {saving ? "Se salvează…" : "Salvează"}
        </NMButton>
      </form>
    </section>
  );
}
