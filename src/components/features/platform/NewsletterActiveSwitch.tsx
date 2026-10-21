"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMSwitch } from "@/components/nm/switch";
import { setNewsletterActive } from "@/features/platform/server/databases";
import { notify } from "@/lib/toast";

// Newslettere row switch: on = the address gets the newsletter. Flips
// optimistically and rolls back if the action fails.
export function NewsletterActiveSwitch({
  id,
  email,
  active,
}: {
  id: string;
  email: string;
  active: boolean;
}) {
  const router = useRouter();
  const [checked, setChecked] = React.useState(active);
  const [pending, setPending] = React.useState(false);

  async function toggle(next: boolean) {
    setChecked(next);
    setPending(true);
    try {
      const result = await setNewsletterActive({ id, active: next });
      if (!result.ok) {
        setChecked(!next);
        notify.error(result.message);
        return;
      }
      if (next) notify.success(`${email} a fost reactivat.`);
      else notify.warning(`${email} a fost dezactivat.`);
      router.refresh();
    } catch {
      // The action never answered (network, server error): show the stored
      // state again instead of a change that was not saved.
      setChecked(!next);
      notify.error("Modificarea nu s-a salvat. Încercați din nou.");
    } finally {
      setPending(false);
    }
  }

  return (
    <NMSwitch
      checked={checked}
      disabled={pending}
      aria-label={`Newsletter activ pentru ${email}`}
      onCheckedChange={(next) => void toggle(next)}
    />
  );
}
