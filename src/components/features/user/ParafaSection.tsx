"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import { NMField, NMInput } from "@/components/nm/input";
import { getMyParafa, saveMyParafa } from "@/features/profile/server/parafa";
import { notify } from "@/lib/toast";

// Profil → Date personale: the physician's parafă code. Hidden for members
// who are not physicians (getMyParafa returns null for them).
//
// Fetched on mount: the profile page renders inside the (practice) column,
// which remounts when the cabinet changes (AGENTS.md), so this never shows
// another cabinet's member row.

export function ParafaSection() {
  const router = useRouter();
  const [loaded, setLoaded] = React.useState<{ parafa: string } | null | undefined>(undefined);
  const [value, setValue] = React.useState("");
  const [hint, setHint] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    void getMyParafa()
      .then((r) => {
        if (!live) return;
        setLoaded(r);
        setValue(r?.parafa ?? "");
      })
      .catch(() => live && setLoaded(null));
    return () => {
      live = false;
    };
  }, []);

  if (!loaded) return null;
  const dirty = value.trim().toUpperCase() !== loaded.parafa;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (pending || !dirty) return;
    setPending(true);
    try {
      const r = await saveMyParafa({ parafa: value });
      if (!r.ok) {
        notify.error(r.error);
        return;
      }
      setLoaded({ parafa: r.parafa });
      setValue(r.parafa);
      setHint(r.warning);
      // Re-renders the layout so the "parafă missing" banner goes away.
      router.refresh();
      if (r.warning) notify.warning(r.warning);
      else notify.success("Codul de parafă a fost salvat.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section id="parafa" className="grid max-w-xl scroll-mt-20 gap-4 border-t border-border-muted pt-6">
      <form onSubmit={handleSave} className="grid gap-3">
        <NMField
          label="Cod parafă"
          htmlFor="profile-parafa"
          hint={
            hint ??
            "Apare pe rețete, trimiteri și documentele emise. Documentele deja emise își păstrează codul de la data emiterii."
          }
        >
          <NMInput
            id="profile-parafa"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="ex.: C12345"
            autoComplete="off"
            maxLength={32}
            className="font-mono uppercase"
          />
        </NMField>
        <div>
          <NMButton
            type="submit"
            size="sm"
            disabled={pending || !dirty}
            className="w-fit"
            hint="Parafa apare pe rețetele și documentele pe care le semnați"
            disabledHint={pending ? "Se salvează…" : "Nu ați schimbat nimic încă"}
          >
            Salvează
          </NMButton>
        </div>
      </form>
    </section>
  );
}
