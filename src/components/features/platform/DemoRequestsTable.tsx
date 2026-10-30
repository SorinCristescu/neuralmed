"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";

import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMButton, nmButtonVariants } from "@/components/nm/button";
import { NMConfirmDialog } from "@/components/nm/confirm-dialog";
import { FilterSearch, FilterSelect } from "@/components/features/platform/TableFilters";
import {
  DEMO_TYPE_GETS,
  DEMO_TYPE_LABEL,
  DEMO_TYPES,
  demoRequestSignals,
  formatDatesRo,
  formatSlots,
  type DemoSignals,
  type DemoType,
} from "@/features/platform/demoSchema";
import type { DemoAccessSummary, IssueResult } from "@/features/demo/server/access";
import type { DemoBookingRow } from "@/features/platform/server/demo";
import {
  deleteDemoRequestAction,
  revokeDemoAccessAction,
  sendDemoAccess,
} from "@/features/platform/server/demoActions";
import { notify } from "@/lib/toast";

// Baze de date → Cereri demo (superAdmin): every request sent through the
// "Programează o demonstrație" form on /contact, newest first. The Tip demo
// column says what the prospect asked for (the dialog adds what they are due
// to receive);
// Semnale marks repeated requests and possible duplicates
// (docs/plans/acces-demo-prospecti.md). A search box matches the practice,
// the contact person or the email; dropdowns filter by type, status and
// signal, and sort. Only the rows scroll; the header stays put. A row shows who and what; the button at its end opens
// everything the form sent.
// The status is changed in Campanii; the dialog issues, re-sends and revokes
// the e-mail's demo access (docs/plans/demo-lansare-si-linkuri.md).

const STATUSES = ["new", "confirmed", "done", "cancelled"] as const;
const STATUS_LABEL: Record<(typeof STATUSES)[number], string> = {
  new: "Nouă",
  confirmed: "Confirmată",
  done: "Ținută",
  cancelled: "Anulată",
};

type SignalFilter = "all" | "repeated" | "duplicate" | "none";
const SIGNAL_LABEL: Record<SignalFilter, string> = {
  all: "Toate",
  repeated: "Cerere repetată",
  duplicate: "Posibil duplicat",
  none: "Fără semnale",
};

type SortKey = "newest" | "oldest" | "practice";
const SORT_LABEL: Record<SortKey, string> = {
  newest: "Cele mai noi",
  oldest: "Cele mai vechi",
  practice: "Cabinet A–Z",
};
const SORTERS: Record<SortKey, (a: DemoBookingRow, b: DemoBookingRow) => number> = {
  newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
  oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
  practice: (a, b) => a.practiceName.localeCompare(b.practiceName, "ro"),
};

// Case- and diacritic-insensitive, so "stefanescu" finds "Ștefănescu".
const fold = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

// Badge tint per type: the more of the team's time a request needs, the
// stronger it reads.
const TYPE_BADGE: Record<DemoType, string> = {
  link: "border-border-muted text-muted-foreground",
  online: "border-primary text-primary",
  onsite: "border-primary bg-primary text-primary-foreground",
};

// Every badge in the table, one size: type, signals and access read as one
// family (same height, padding, type), only their colours differ.
function Badge({ tone, children }: { tone: string; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex h-5 items-center whitespace-nowrap border px-2 font-mono text-[10px] leading-none uppercase tracking-[0.04em] ${tone}`}
    >
      {children}
    </span>
  );
}

const HEADERS = ["Cabinet", "Tip demo", "Semnale", "Persoana de contact", "E-mail", "Telefon", "Oraș"];

const statusLabel = (status: string) => STATUS_LABEL[status as (typeof STATUSES)[number]] ?? status;

// In a row the badge alone; in the details dialog, with what the prospect
// is due to receive.
function TypeBadge({ type, withGets = false }: { type: DemoType; withGets?: boolean }) {
  return (
    <span className="grid justify-items-start gap-1">
      <Badge tone={TYPE_BADGE[type]}>{DEMO_TYPE_LABEL[type]}</Badge>
      {withGets && (
        <span className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{DEMO_TYPE_GETS[type]}</span>
      )}
    </span>
  );
}

const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", { day: "numeric", month: "short", timeZone: "Europe/Bucharest" });

// The e-mail's latest demo access, in a word.
function accessLabel(a: DemoAccessSummary | null): string {
  if (!a) return "Neemis";
  if (a.state === "active") return `Activ · expiră ${fmtDay(a.expiresAt)}`;
  if (a.state === "revoked") return "Oprit";
  return `Expirat ${fmtDay(a.expiresAt)}`;
}

function AccessBadge({ access }: { access: DemoAccessSummary | null }) {
  if (!access) return null;
  const tone = access.state === "active" ? "border-success text-success" : "border-border-muted text-faint";
  return (
    <Badge tone={tone}>{access.state === "active" ? `Acces · ${fmtDay(access.expiresAt)}` : accessLabel(access)}</Badge>
  );
}

// `quiet`: render nothing when there is no signal (the row shows its access
// badge instead); otherwise a faint dash marks the empty cell.
function SignalBadges({ signals, quiet = false }: { signals: DemoSignals | undefined; quiet?: boolean }) {
  if (!signals?.repeated && !signals?.possibleDuplicate) {
    return quiet ? null : <span className="font-mono text-xs text-faint">—</span>;
  }
  return (
    <span className="grid justify-items-start gap-1">
      {signals.repeated && <Badge tone="border-warning text-warning">Cerere repetată</Badge>}
      {signals.possibleDuplicate && <Badge tone="border-warning text-warning">Posibil duplicat</Badge>}
    </span>
  );
}

// Everything one request carries, grouped the way the team works it: what
// was asked, who to reach, when, and the prospect's own words.
function RequestDetails({ r, signals }: { r: DemoBookingRow; signals: DemoSignals | undefined }) {
  const sections: { title: string; items: [string, React.ReactNode][] }[] = [
    {
      title: "Cerere",
      items: [
        ["Tip demo", <TypeBadge key="t" type={r.demoType} withGets />],
        ["Semnale", <SignalBadges key="s" signals={signals} />],
        ["Stare", statusLabel(r.status)],
        ["Primită la", fmt(r.createdAt)],
        ["Campanii", r.linkedToCampaign ? "În pipeline" : "Nu e în pipeline"],
      ],
    },
    {
      title: "Contact",
      items: [
        ["Persoana de contact", r.contactName],
        [
          "E-mail",
          <a key="e" href={`mailto:${r.email}`} className="underline underline-offset-4">
            {r.email}
          </a>,
        ],
        [
          "Telefon",
          r.phone ? (
            <a key="p" href={`tel:${r.phone.replace(/\s/g, "")}`} className="underline underline-offset-4">
              {r.phone}
            </a>
          ) : (
            "—"
          ),
        ],
        ["Oraș", r.city ?? "—"],
        ["Adresa cabinetului", r.address ?? "—"],
      ],
    },
    {
      title: "Acces demo",
      items: [
        ["Stare", accessLabel(r.access)],
        ["Emis la", r.access ? fmt(r.access.createdAt) : "—"],
        ["Prima intrare", r.access?.firstUsedAt ? fmt(r.access.firstUsedAt) : "—"],
        ["Trimis pe e-mail", r.access ? `${r.access.sentCount} ${r.access.sentCount === 1 ? "dată" : "ori"}` : "—"],
      ],
    },
    {
      title: "Programare",
      items: [
        ["Zile preferate", r.preferredDates.length ? formatDatesRo(r.preferredDates) : "—"],
        ["Ore preferate", r.preferredSlots.length ? formatSlots(r.preferredSlots) : "—"],
      ],
    },
  ];

  return (
    <div className="grid gap-5">
      {sections.map((sec) => (
        <section key={sec.title} className="grid gap-2">
          <h3 className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">{sec.title}</h3>
          <dl className="grid gap-x-6 gap-y-2 border-t border-border-muted pt-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
            {sec.items.map(([label, value]) => (
              <React.Fragment key={label}>
                <dt className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">{label}</dt>
                <dd className="min-w-0 break-words font-mono text-sm">{value}</dd>
              </React.Fragment>
            ))}
          </dl>
        </section>
      ))}
      <section className="grid gap-2">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">Mesaj</h3>
        <p className="whitespace-pre-wrap break-words border-t border-border-muted pt-3 text-sm">
          {r.message ?? <span className="font-mono text-faint">Fără mesaj.</span>}
        </p>
      </section>
    </div>
  );
}

export function DemoRequestsTable({ rows: allRows }: { rows: DemoBookingRow[] }) {
  // Deleted here: gone at once, without waiting for the refreshed list.
  const [removed, setRemoved] = React.useState<ReadonlySet<string>>(() => new Set());
  const rows = React.useMemo(() => allRows.filter((r) => !removed.has(r.id)), [allRows, removed]);
  const [type, setType] = React.useState<"all" | DemoType>("all");
  const [status, setStatus] = React.useState<"all" | (typeof STATUSES)[number]>("all");
  const [signal, setSignal] = React.useState<SignalFilter>("all");
  const [sort, setSort] = React.useState<SortKey>("newest");
  const [query, setQuery] = React.useState("");
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [deleteId, setDeleteId] = React.useState<string | null>(null);
  const router = useRouter();

  const signals = React.useMemo(() => demoRequestSignals(rows), [rows]);
  const fresh = rows.filter((r) => r.status === "new").length;

  const needle = fold(query.trim());
  const matchQuery = (r: DemoBookingRow) =>
    !needle || [r.practiceName, r.contactName, r.email].some((f) => fold(f).includes(needle));
  const matchType = (r: DemoBookingRow, t: typeof type) => t === "all" || r.demoType === t;
  const matchStatus = (r: DemoBookingRow, s: typeof status) => s === "all" || r.status === s;
  const matchSignal = (r: DemoBookingRow, f: SignalFilter) => {
    const s = signals.get(r.id);
    if (f === "repeated") return !!s?.repeated;
    if (f === "duplicate") return !!s?.possibleDuplicate;
    if (f === "none") return !s?.repeated && !s?.possibleDuplicate;
    return true;
  };
  // Rows passing the search plus the given filters; each dropdown counts
  // with its own option swapped in.
  const matching = (f: { type?: typeof type; status?: typeof status; signal?: SignalFilter }) =>
    rows.filter(
      (r) =>
        matchQuery(r) &&
        matchType(r, f.type ?? type) &&
        matchStatus(r, f.status ?? status) &&
        matchSignal(r, f.signal ?? signal),
    );
  const shown = matching({}).sort(SORTERS[sort]);
  const openRow = rows.find((r) => r.id === openId);
  const deleteRow = rows.find((r) => r.id === deleteId);

  async function deleteRequest(r: DemoBookingRow) {
    try {
      const result = await deleteDemoRequestAction({ id: r.id });
      if (!result.ok) return void notify.error(result.message);
      setRemoved((prev) => new Set(prev).add(r.id));
      notify.warning(`Cererea ${r.practiceName} a fost ștearsă.`);
      router.refresh();
    } catch {
      notify.error("Cererea nu s-a putut șterge. Încercați din nou.");
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <p className="shrink-0 font-mono text-xs text-muted-foreground">
        {rows.length === 0
          ? "Nicio cerere încă."
          : `${rows.length} ${rows.length === 1 ? "cerere" : "cereri"} · ${fresh} ${fresh === 1 ? "nouă" : "noi"}`}
      </p>
      {rows.length === 0 ? (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          Cererile trimise prin formularul „Programează o demonstrație” de pe pagina Contact apar aici.
        </p>
      ) : (
        <>
          {/* Search, the three filters and the sort share one row on wide
              screens. An option's number is what picking it would show. */}
          <div className="grid shrink-0 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
            <FilterSearch
              id="demo-search"
              placeholder="Cabinet, persoana de contact sau e-mail…"
              value={query}
              onChange={setQuery}
              className="sm:col-span-2 lg:col-span-1"
            />
            <FilterSelect
              id="demo-filter-type"
              label="Tip demo"
              options={["all", ...DEMO_TYPES] as const}
              labels={{ all: "Toate", ...DEMO_TYPE_LABEL }}
              value={type}
              onChange={setType}
              count={(t) => matching({ type: t }).length}
            />
            <FilterSelect
              id="demo-filter-status"
              label="Stare"
              options={["all", ...STATUSES] as const}
              labels={{ all: "Toate", ...STATUS_LABEL }}
              value={status}
              onChange={setStatus}
              count={(s) => matching({ status: s }).length}
            />
            <FilterSelect
              id="demo-filter-signal"
              label="Semnale"
              options={["all", "repeated", "duplicate", "none"] as const}
              labels={SIGNAL_LABEL}
              value={signal}
              onChange={setSignal}
              count={(f) => matching({ signal: f }).length}
            />
            <FilterSelect
              id="demo-sort"
              label="Sortare"
              options={["newest", "oldest", "practice"] as const}
              labels={SORT_LABEL}
              value={sort}
              onChange={setSort}
            />
          </div>
          {shown.length === 0 ? (
            <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
              {needle ? `Nicio cerere pentru „${query.trim()}” cu filtrele alese.` : "Nicio cerere pentru filtrele alese."}
            </p>
          ) : (
            // The page never scrolls; this box does, under a sticky header.
            // The header's bottom rule is an inset shadow: with
            // border-collapse, a <tr> border scrolls away with the body.
            <div className="min-h-0 flex-1 overflow-auto overscroll-contain border border-border-muted">
              <table className="w-full border-collapse">
                <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--color-border-muted)]">
                  <tr className="border-b border-border-muted text-left">
                    {HEADERS.map((h) => (
                      <th
                        key={h}
                        scope="col"
                        className="whitespace-nowrap p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground"
                      >
                        {h}
                      </th>
                    ))}
                    <th scope="col" className="p-3">
                      <span className="sr-only">Acțiuni</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const s = signals.get(r.id);
                    return (
                      <tr key={r.id} className="border-b border-dashed border-border-muted align-middle">
                        <td className="p-3 font-mono text-sm">
                          {r.practiceName}
                          {r.linkedToCampaign && (
                            <span className="block font-mono text-[10px] uppercase text-muted-foreground">în pipeline</span>
                          )}
                        </td>
                        <td className="p-3">
                          <TypeBadge type={r.demoType} />
                        </td>
                        <td className="p-3">
                          <span className="grid justify-items-start gap-1">
                            <SignalBadges signals={s} quiet={r.access !== null} />
                            <AccessBadge access={r.access} />
                          </span>
                        </td>
                        <td className="p-3 font-mono text-xs">{r.contactName}</td>
                        <td className="p-3 font-mono text-xs">{r.email}</td>
                        <td className="whitespace-nowrap p-3 font-mono text-xs text-muted-foreground">{r.phone ?? "—"}</td>
                        <td className="p-3 font-mono text-xs text-muted-foreground">{r.city ?? "—"}</td>
                        <td className="p-3">
                          <span className="flex items-center justify-end gap-2">
                            <NMButton
                              type="button"
                              variant="ghost"
                              size="sm"
                              // Same 20px height as the badges in the row.
                              className="h-5 px-2 py-0 text-[10px] leading-none"
                              aria-label={`Vezi cererea ${r.practiceName}`}
                              onClick={() => setOpenId(r.id)}
                            >
                              Vezi
                            </NMButton>
                            <button
                              type="button"
                              aria-label={`Șterge cererea ${r.practiceName}`}
                              onClick={() => setDeleteId(r.id)}
                              className="inline-flex size-5 items-center justify-center border border-border text-muted-foreground transition-colors duration-150 ease-out outline-none hover:border-destructive hover:bg-destructive hover:text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <NMDialog open={openRow !== undefined} onOpenChange={(open) => !open && setOpenId(null)}>
        <NMDialogContent className="sm:w-full sm:max-w-2xl">
          {openRow && (
            <>
              <NMDialogHeader>
                <NMDialogTitle>{openRow.practiceName}</NMDialogTitle>
                <NMDialogDescription>
                  {`Cerere de demo primită la ${fmt(openRow.createdAt)}`}
                </NMDialogDescription>
              </NMDialogHeader>
              <RequestDetails r={openRow} signals={signals.get(openRow.id)} />
              <AccessActions key={openRow.id} r={openRow} />
            </>
          )}
        </NMDialogContent>
      </NMDialog>

      <NMConfirmDialog
        open={deleteRow !== undefined}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Ștergeți cererea?"
        description={
          deleteRow && (
            <>
              <p>
                Cererea de la <strong className="text-foreground">{deleteRow.practiceName}</strong> ({deleteRow.email})
                se șterge definitiv din baza de date.
              </p>
              {deleteRow.access?.state === "active" && (
                <p>Linkul de acces demo al acestui e-mail se dezactivează odată cu ea.</p>
              )}
            </>
          )
        }
        confirmLabel="Șterge cererea"
        pendingLabel="Se șterge…"
        tone="danger"
        onConfirm={() => (deleteRow ? deleteRequest(deleteRow) : Promise.resolve())}
      />
    </div>
  );
}

// The dialog footer: issue or re-send the e-mail's access, show the link
// (to copy, or to send from your own mailbox when Resend is not set up), and
// revoke it.
function AccessActions({ r }: { r: DemoBookingRow }) {
  const router = useRouter();
  const [pending, setPending] = React.useState<"send" | "revoke" | null>(null);
  const [issued, setIssued] = React.useState<Extract<IssueResult, { ok: true }> | null>(null);
  const [confirm, setConfirm] = React.useState<"send" | "revoke" | "override" | null>(null);
  const active = r.access?.state === "active";

  async function send(override = false) {
    setPending("send");
    try {
      const result = await sendDemoAccess(override ? { requestId: r.id, override: true } : { requestId: r.id });
      if (!result.ok) {
        // The 2-in-90-days cap: a person may still decide to give one more.
        if (result.cap && !override) setConfirm("override");
        else notify.error(result.message);
        return;
      }
      setIssued(result);
      if (result.emailed) notify.success(`Linkul a fost trimis la ${r.email}.`);
      else if (result.kind === "throttled") notify.warning("Linkul a fost trimis acum mai puțin de o oră. Îl puteți copia.");
      else notify.warning("E-mailul nu este configurat. Copiați linkul sau trimiteți-l din e-mailul dvs.");
      router.refresh();
    } catch {
      notify.error("Accesul nu s-a putut emite. Încercați din nou.");
    } finally {
      setPending(null);
    }
  }

  async function revoke() {
    if (!r.access) return;
    setPending("revoke");
    try {
      const result = await revokeDemoAccessAction({ accessId: r.access.id });
      if (!result.ok) notify.error(result.message);
      else {
        notify.warning(`Accesul demo pentru ${r.email} a fost oprit.`);
        setIssued(null);
      }
      router.refresh();
    } catch {
      notify.error("Accesul nu s-a putut opri. Încercați din nou.");
    } finally {
      setPending(null);
    }
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      notify.success("Linkul a fost copiat.");
    } catch {
      notify.error("Nu am putut copia. Selectați linkul și copiați-l manual.");
    }
  }

  const mailto = issued
    ? `mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent(issued.email.subject)}&body=${encodeURIComponent(issued.email.text)}`
    : null;

  return (
    <>
      {issued && (
        <section className="grid gap-2 border border-border-muted p-3" aria-label="Linkul de acces">
          <p className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">
            Linkul de acces · valabil până pe {fmtDay(issued.expiresAt)}
          </p>
          <p className="break-all font-mono text-xs">{issued.link}</p>
          <div className="flex flex-wrap gap-2">
            <NMButton type="button" variant="ghost" size="sm" onClick={() => void copy(issued.link)}>
              Copiază linkul
            </NMButton>
            {!issued.emailed && mailto && (
              <a href={mailto} className={nmButtonVariants({ variant: "ghost", size: "sm" })}>
                Scrie e-mailul
              </a>
            )}
          </div>
        </section>
      )}
      <NMDialogFooter closeSize="sm" closeDisabled={pending !== null}>
        <NMButton
          type="button"
          variant="danger"
          size="sm"
          disabled={!active || pending !== null}
          onClick={() => setConfirm("revoke")}
        >
          {pending === "revoke" ? "Se oprește…" : "Dezactivează linkul de acces"}
        </NMButton>
        <NMButton type="button" size="sm" disabled={pending !== null} onClick={() => setConfirm("send")}>
          {pending === "send" ? "Se trimite…" : active ? "Retrimite linkul" : "Trimite acces demo"}
        </NMButton>
      </NMDialogFooter>

      <NMConfirmDialog
        open={confirm === "revoke"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Dezactivați linkul de acces?"
        description={
          <p>
            Linkul trimis la <strong className="text-foreground">{r.email}</strong> nu va mai funcționa, iar contul demo
            al cabinetului se șterge. Pentru acces din nou, trimiteți un link nou.
          </p>
        }
        confirmLabel="Dezactivează linkul"
        pendingLabel="Se oprește…"
        tone="danger"
        onConfirm={revoke}
      />
      <NMConfirmDialog
        open={confirm === "send"}
        // Closes only itself: a cap answer opens «Trimite oricum» meanwhile.
        onOpenChange={(open) => !open && setConfirm((c) => (c === "send" ? null : c))}
        title={active ? "Retrimiteți linkul de acces?" : "Trimiteți accesul demo?"}
        description={
          <p>
            {active
              ? "Același link, valabil până la data deja stabilită, pleacă din nou la "
              : "Un link personal, valabil 14 zile, pleacă la "}
            <strong className="text-foreground">{r.email}</strong>.
          </p>
        }
        confirmLabel={active ? "Retrimite linkul" : "Trimite accesul"}
        pendingLabel="Se trimite…"
        onConfirm={() => send()}
      />
      <NMConfirmDialog
        open={confirm === "override"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="Trimiteți totuși accesul?"
        description={
          <p>
            <strong className="text-foreground">{r.email}</strong> a primit deja 2 accesuri demo în ultimele 90 de
            zile. Dacă îi dați încă unul, pleacă un link nou, valabil 14 zile. Decizia se înregistrează în jurnal.
          </p>
        }
        confirmLabel="Trimite oricum"
        pendingLabel="Se trimite…"
        onConfirm={() => send(true)}
      />
    </>
  );
}
