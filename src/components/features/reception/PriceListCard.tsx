"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel } from "@/components/nm/input";
import { NMSwitch } from "@/components/nm/switch";
import {
  getPriceSettings,
  savePriceSettings,
} from "@/features/reception/server/actions";
import { notify } from "@/lib/toast";

// What the reception assistant may say about money (spec §7).
//
// Two facts: the list itself, and whether the assistant is ALLOWED to speak
// it. With the switch off (the default) the agent tells price questions
// "un coleg de la recepție vă poate comunica prețurile" and offers handoff —
// it never improvises a number. Self-fetching like KioskDevicesCard: the
// action returns null for non-admins, so the card simply doesn't render.

type Entry = { label: string; amountRON: number };

export function PriceListCard() {
  const [loaded, setLoaded] = React.useState(false);
  const [visible, setVisible] = React.useState(false);
  const [prices, setPrices] = React.useState<Entry[]>([]);
  const [disclose, setDisclose] = React.useState(false);
  const [label, setLabel] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [pending, setPending] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    void getPriceSettings()
      .then((s) => {
        if (!live || !s) return;
        setPrices(s.priceList);
        setDisclose(s.voicePriceDisclosure);
        setVisible(true);
      })
      .catch(() => undefined)
      .finally(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, []);

  const persist = async (next: Entry[], nextDisclose: boolean) => {
    setPending(true);
    const result = await savePriceSettings({
      priceList: next,
      voicePriceDisclosure: nextDisclose,
    });
    setPending(false);
    if (!result.ok) {
      notify.error(result.error.message);
      return false;
    }
    setPrices(next);
    setDisclose(nextDisclose && next.length > 0);
    return true;
  };

  if (!loaded || !visible) return null;

  const onAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = label.trim();
    const value = Number(amount);
    if (!name || !Number.isFinite(value) || value < 0) {
      notify.error("Completați denumirea și o sumă validă în lei.");
      return;
    }
    if (await persist([...prices, { label: name, amountRON: value }], disclose)) {
      setLabel("");
      setAmount("");
    }
  };

  return (
    <section className="flex flex-col gap-5 border border-border-muted bg-card p-6" data-doc="sectiune-preturi">
      <div className="grid gap-1">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Prețuri comunicate de asistent
        </h2>
        <p className="text-sm text-muted-foreground">
          Cu opțiunea activată, asistentul poate spune pacienților prețurile de
          mai jos. Dezactivată, întrebările despre prețuri sunt îndrumate către
          recepție.
        </p>
      </div>

      <label className="flex items-center gap-3 text-sm">
        <NMSwitch
          checked={disclose}
          disabled={pending || prices.length === 0}
          onCheckedChange={(on) => void persist(prices, on)}
        />
        Asistentul poate comunica prețurile
      </label>

      <form onSubmit={onAdd} className="flex flex-wrap items-end gap-3">
        <div className="grid min-w-[12rem] flex-1 gap-1">
          <NMLabel htmlFor="price-label" className="text-[11px]">
            Serviciu
          </NMLabel>
          <NMInput
            id="price-label"
            value={label}
            onChange={(e) => setLabel(e.currentTarget.value)}
            placeholder="Consultație cardiologie"
            disabled={pending}
          />
        </div>
        <div className="grid w-28 gap-1">
          <NMLabel htmlFor="price-amount" className="text-[11px]">
            Lei
          </NMLabel>
          <NMInput
            id="price-amount"
            value={amount}
            onChange={(e) => setAmount(e.currentTarget.value)}
            inputMode="numeric"
            placeholder="250"
            disabled={pending}
          />
        </div>
        <NMButton type="submit" size="sm" disabled={pending}>
          Adaugă
        </NMButton>
      </form>

      {prices.length === 0 ? (
        <p className="text-sm text-muted-foreground">Niciun preț configurat.</p>
      ) : (
        <ul className="grid gap-px border border-border-muted bg-border-muted">
          {prices.map((p, i) => (
            <li
              key={`${p.label}-${i}`}
              className="flex items-center justify-between gap-3 bg-card p-3"
            >
              <span className="min-w-0 truncate text-sm">{p.label}</span>
              <span className="flex items-center gap-3">
                <span className="font-mono text-sm">{p.amountRON} lei</span>
                <NMButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() =>
                    void persist(
                      prices.filter((_, idx) => idx !== i),
                      disclose,
                    )
                  }
                >
                  Șterge
                </NMButton>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
