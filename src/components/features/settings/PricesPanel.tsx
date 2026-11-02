"use client";

import * as React from "react";
import { Pencil, Plus } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { NMSwitch } from "@/components/nm/switch";
import { Hint } from "@/components/ui/hint";
import { SPECIALTIES, specialtyLabel, type SpecialtyValue } from "@/features/onboarding/specialties";
import { formatLei, parseLeiToCents } from "@/features/visit-types/pricing";
import {
  deleteVisitTypeSetting,
  getPricesView,
  saveVisitType,
  setPriceDisclosure,
} from "@/features/visit-types/server/actions";
import type { PricesView, VisitTypeRow } from "@/features/visit-types/server/settings";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Organizație › Prețuri (7.7). The cabinet's visit types after onboarding —
// the one price list — and whether the Recepția AI may say those prices. The
// doctor's assistant always sees them. Self-fetching: the action returns
// null for a member who is not an administrator, and the panel renders
// nothing.

const NONE = "none";

const CHIP = "inline-block px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em]";

export function PricesPanel() {
  const [view, setView] = React.useState<PricesView | null>(null);
  const [editing, setEditing] = React.useState<VisitTypeRow | "new" | null>(null);

  const load = React.useCallback(async () => {
    try {
      setView(await getPricesView());
    } catch {
      notify.error("Tipurile de vizită nu s-au putut încărca — reîncercați.");
    }
  }, []);

  React.useEffect(() => {
    let live = true;
    getPricesView()
      .then((v) => {
        if (live) setView(v);
      })
      .catch(() => notify.error("Tipurile de vizită nu s-au putut încărca — reîncercați."));
    return () => {
      live = false;
    };
  }, []);

  if (!view) return null;

  return (
    <div className="grid max-w-4xl content-start gap-6">
      <DisclosureCard
        on={view.disclosePrices}
        onChange={(on) => setView((v) => (v ? { ...v, disclosePrices: on } : v))}
      />

      <section className="grid gap-4 border border-border-muted bg-card p-6" data-doc="sectiune-tipuri-vizita">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid gap-1">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
              Tipuri de vizită
            </h2>
            <p className="max-w-prose text-sm text-muted-foreground">
              Serviciile pe care le alegeți la fiecare programare, cu durata și prețul lor. Un tip de vizită folosit la
              programări nu se șterge: îl dezactivați, iar istoricul rămâne.
            </p>
          </div>
          <NMButton
            type="button"
            size="sm"
            onClick={() => setEditing("new")}
            hint="Un serviciu nou, cu durata și prețul lui"
            hintSide="left"
          >
            <Plus aria-hidden /> Tip de vizită nou
          </NMButton>
        </div>

        {view.visitTypes.length === 0 ? (
          <p className="border border-dashed border-border-muted p-6 text-center text-sm text-muted-foreground">
            Cabinetul nu are încă tipuri de vizită.
          </p>
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border-muted text-left font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                <th className="py-2 pr-3 font-medium">Denumire</th>
                <th className="py-2 pr-3 font-medium">Durată</th>
                <th className="py-2 pr-3 text-right font-medium">Preț</th>
                <th className="py-2 pr-3 font-medium">
                  <span className="sr-only">Stare</span>
                </th>
                <th className="py-2 font-medium">
                  <span className="sr-only">Acțiuni</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {view.visitTypes.map((t) => (
                <tr
                  key={t.id}
                  aria-label={t.name}
                  className={cn("border-b border-dashed border-border-muted", !t.active && "text-muted-foreground")}
                >
                  <td className="py-2.5 pr-3">
                    <span className="block font-mono">{t.name}</span>
                    <span className="block font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                      {specialtyLabel(t.specialty)}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 font-mono tabular-nums">{t.durationMin} min</td>
                  <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{formatLei(t.priceCents)}</td>
                  <td className="py-2.5 pr-3">
                    <span className="flex flex-wrap gap-1">
                      {!t.active && (
                        <Hint text="Nu se mai poate alege la programări; istoricul rămâne">
                          <span className={cn(CHIP, "bg-surface-deep text-muted-foreground")}>Inactiv</span>
                        </Hint>
                      )}
                      {t.modality === "video" && (
                        <Hint text="Teleconsultație: se ține prin video, din portal">
                          <span className={cn(CHIP, "bg-primary-soft text-primary-strong")}>Video</span>
                        </Hint>
                      )}
                      {t.active && t.onlineBooking && (
                        <Hint text="Pacienții îl pot programa singuri, din portal">
                          <span className={cn(CHIP, "bg-surface-card text-muted-foreground")}>Online</span>
                        </Hint>
                      )}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    <Hint text="Modifică numele, durata, prețul și programarea online" side="left">
                      <button
                        type="button"
                        aria-label={`Modifică ${t.name}`}
                        onClick={() => setEditing(t)}
                        className="inline-flex text-muted-foreground outline-none transition-colors duration-150 ease-out hover:text-foreground focus-visible:text-foreground"
                      >
                        <Pencil className="size-4" />
                      </button>
                    </Hint>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {editing && (
        <VisitTypeDialog
          key={editing === "new" ? "new" : editing.id}
          row={editing === "new" ? null : editing}
          templates={view.templates}
          telemedicine={view.telemedicine}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

function DisclosureCard({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const [pending, setPending] = React.useState(false);

  async function toggle(next: boolean) {
    setPending(true);
    onChange(next);
    try {
      const result = await setPriceDisclosure({ on: next });
      if (!result.ok) {
        onChange(!next);
        notify.error(result.error.message);
      }
    } catch {
      onChange(!next);
      notify.error("Setarea nu s-a salvat — reîncercați.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="grid gap-3 border border-border-muted bg-card p-6" data-doc="sectiune-preturi">
      <label className="flex items-center gap-3 text-sm font-medium">
        <NMSwitch
          checked={on}
          disabled={pending}
          onCheckedChange={(v) => void toggle(v)}
          aria-label="Recepția AI poate comunica prețurile"
        />
        Recepția AI poate comunica prețurile
      </label>
      <p className="max-w-prose text-sm text-muted-foreground">
        Pornit, Recepția AI spune pacienților prețurile tipurilor de vizită active. Oprit, întrebările despre prețuri
        sunt îndrumate către un coleg. Asistentul medicului vede prețurile mereu.
      </p>
    </section>
  );
}

function VisitTypeDialog({
  row,
  templates,
  telemedicine,
  onClose,
  onSaved,
}: {
  row: VisitTypeRow | null;
  templates: PricesView["templates"];
  /** Telemedicina is available: offer the «Teleconsultație» switch (#251). */
  telemedicine: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = React.useState(row?.name ?? "");
  const [specialty, setSpecialty] = React.useState<string>(row?.specialty ?? "cardiologie");
  const [duration, setDuration] = React.useState(String(row?.durationMin ?? 30));
  const [price, setPrice] = React.useState(row ? (row.priceCents / 100).toString().replace(".", ",") : "");
  const [note, setNote] = React.useState(row?.noteTemplateId ?? NONE);
  const [intake, setIntake] = React.useState(row?.intakeTemplateId ?? NONE);
  const [online, setOnline] = React.useState(row?.onlineBooking ?? false);
  const [active, setActive] = React.useState(row?.active ?? true);
  const [video, setVideo] = React.useState(row?.modality === "video");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  const noteTemplates = templates.filter((t) => t.kind === "clinical_note");
  const intakeTemplates = templates.filter((t) => t.kind === "previsit_intake");
  const used = row?.appointmentCount ?? 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const priceCents = parseLeiToCents(price);
    if (priceCents === null) {
      setError("Prețul trebuie să fie o sumă în lei, de exemplu 250 sau 250,50.");
      return;
    }
    if (video && priceCents <= 0) {
      setError("O teleconsultație are un preț mai mare decât 0.");
      return;
    }
    const durationMin = Number(duration);
    if (!Number.isInteger(durationMin) || durationMin < 5 || durationMin > 240) {
      setError("Durata este între 5 și 240 de minute.");
      return;
    }
    setError(null);
    setPending(true);
    try {
      const result = await saveVisitType({
        ...(row ? { id: row.id } : {}),
        name: name.trim(),
        specialty: specialty as SpecialtyValue,
        durationMin,
        priceCents,
        noteTemplateId: note === NONE ? null : note,
        intakeTemplateId: intake === NONE ? null : intake,
        onlineBooking: online,
        active,
        ...(telemedicine || row?.modality === "video" ? { modality: video ? ("video" as const) : ("office" as const) } : {}),
      });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      notify.success(row ? "Tipul de vizită a fost salvat." : "Tipul de vizită a fost adăugat.");
      await onSaved();
    } catch {
      setError("Tipul de vizită nu s-a salvat — reîncercați.");
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!row) return;
    setPending(true);
    try {
      const result = await deleteVisitTypeSetting({ id: row.id });
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      notify.success("Tipul de vizită a fost șters.");
      await onSaved();
    } catch {
      setError("Tipul de vizită nu s-a șters — reîncercați.");
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>{row ? "Modifică tipul de vizită" : "Tip de vizită nou"}</NMDialogTitle>
          <NMDialogDescription>
            Durata ocupă intervalul din calendar. Prețul îl vede asistentul medicului și, dacă permiteți, Recepția AI.
          </NMDialogDescription>
        </NMDialogHeader>

        <form onSubmit={save} className="grid gap-4" noValidate>
          <NMField label="Denumire" htmlFor="vt-name">
            <NMInput
              id="vt-name"
              required
              placeholder="ex. Consultație cardiologie inițială"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </NMField>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-2">
              <NMLabel htmlFor="vt-specialty">Specialitate</NMLabel>
              <NMSelect value={specialty} onValueChange={setSpecialty}>
                <NMSelectTrigger id="vt-specialty" aria-label="Specialitate">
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
            </div>
            <NMField label="Durată (min)" htmlFor="vt-duration">
              <NMInput
                id="vt-duration"
                inputMode="numeric"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
              />
            </NMField>
            <NMField label="Preț (lei)" htmlFor="vt-price">
              <NMInput
                id="vt-price"
                inputMode="decimal"
                placeholder="250"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </NMField>
          </div>

          <div className="grid gap-3">
            <TemplateSelect
              id="vt-note"
              label="Notă clinică"
              value={note}
              onChange={setNote}
              options={noteTemplates}
            />
            <TemplateSelect
              id="vt-intake"
              label="Chestionar pre-consult"
              value={intake}
              onChange={setIntake}
              options={intakeTemplates}
            />
          </div>

          <div className="grid gap-3">
            {(telemedicine || row?.modality === "video") && (
              <label className="flex items-center gap-3 text-sm" data-doc="comutator-teleconsultatie">
                <NMSwitch checked={video} onCheckedChange={setVideo} aria-label="Teleconsultație (video)" />
                <span>
                  Teleconsultație (video)
                  <span className="block text-xs text-muted-foreground">
                    Se ține prin video, din portal, cu medicii aleși în Organizație › Teleconsultații. Are mereu un preț.
                  </span>
                </span>
              </label>
            )}
            <label className="flex items-center gap-3 text-sm">
              <NMSwitch checked={online} onCheckedChange={setOnline} aria-label="Se poate programa online" />
              <span>
                Se poate programa online
                <span className="block text-xs text-muted-foreground">
                  Pacienții cabinetului îl pot programa singuri din portal.
                </span>
              </span>
            </label>
            <label className="flex items-center gap-3 text-sm">
              <NMSwitch checked={active} onCheckedChange={setActive} aria-label="Activ" />
              <span>
                Activ
                <span className="block text-xs text-muted-foreground">
                  Inactiv, nu mai poate fi ales la programări noi. Programările existente rămân.
                </span>
              </span>
            </label>
          </div>

          {row && used > 0 && (
            <p className="text-xs text-muted-foreground">
              Folosit la {used === 1 ? "o programare" : `${used} programări`}: se poate dezactiva, dar nu șterge.
            </p>
          )}

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          <NMDialogFooter closeDisabled={pending}>
            {row && used === 0 && (
              <NMButton
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => void remove()}
                hint="Tipul de vizită dispare; nicio programare nu îl folosește"
              >
                Șterge
              </NMButton>
            )}
            <NMButton
              type="submit"
              disabled={pending || name.trim().length < 2}
              hint="Tipul de vizită apare la programări cu aceste date"
              disabledHint={pending ? "Se salvează…" : "Scrieți întâi numele tipului de vizită"}
            >
              {pending ? "Se salvează…" : "Salvează"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}

function TemplateSelect({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { id: string; name: string }[];
}) {
  return (
    <div className="grid min-w-0 gap-2">
      <NMLabel htmlFor={id}>{label}</NMLabel>
      <NMSelect value={value} onValueChange={onChange}>
        <NMSelectTrigger id={id} aria-label={label} className="w-full min-w-0">
          <NMSelectValue />
        </NMSelectTrigger>
        <NMSelectContent>
          <NMSelectItem value={NONE}>Fără</NMSelectItem>
          {options.map((o) => (
            <NMSelectItem key={o.id} value={o.id}>
              {o.name}
            </NMSelectItem>
          ))}
        </NMSelectContent>
      </NMSelect>
    </div>
  );
}
