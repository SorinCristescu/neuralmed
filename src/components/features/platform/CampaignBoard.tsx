"use client";

import * as React from "react";

import {
  changeTargetStatus,
  getCampaignTarget,
  importCampaignTargets,
  logCampaignActivity,
  registerOptOut,
  saveCampaignTarget,
} from "@/features/platform/server/campaignActions";
import {
  PIPELINE_STATUSES,
  type CabinetTarget,
} from "@/features/platform/campaigns-shared";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMInput, NMLabel, NMTextarea } from "@/components/nm/input";
import { notify } from "@/lib/toast";

// Campaigns board (W4 — TASK-113). List-grouped pipeline (no dnd in v1);
// opt-out badges everywhere; outreach transitions surface the registry
// refusal verbatim. Legitimate-interest framing per the playbook is in the
// header copy — the tool records entity outreach, it never automates it.

const STATUS_LABEL: Record<string, string> = {
  identificat: "Identificat",
  calificat: "Calificat",
  contactat: "Contactat",
  demo_programat: "Demo programat",
  pilot: "Pilot",
  client: "Client",
  respins: "Respins",
  inactiv: "Inactiv",
};

type Detail = NonNullable<Awaited<ReturnType<typeof getCampaignTarget>>>;

export function CampaignBoard({ initialTargets }: { initialTargets: CabinetTarget[] }) {
  const [targets, setTargets] = React.useState(initialTargets);
  const [detail, setDetail] = React.useState<Detail | null>(null);
  const [panel, setPanel] = React.useState<"none" | "new" | "import" | "optout">(
    "none",
  );
  const [busy, setBusy] = React.useState(false);

  async function refreshDetail(id: string) {
    const d = await getCampaignTarget(id);
    if (d) setDetail(d);
  }

  async function openDetail(id: string) {
    await refreshDetail(id);
  }

  async function handleStatus(id: string, status: string) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await changeTargetStatus({ id, status: status as never });
      if (!result.ok) return void notify.error(result.message);
      setTargets(
        targets.map((t) => (t.id === id ? { ...t, status: status as never } : t)),
      );
      await refreshDetail(id);
    } finally {
      setBusy(false);
    }
  }

  const grouped = PIPELINE_STATUSES.map((status) => ({
    status,
    items: targets.filter((t) => t.status === status),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <NMButton size="sm" onClick={() => setPanel("new")}>
          Cabinet nou
        </NMButton>
        <NMButton size="sm" variant="ghost" onClick={() => setPanel("import")}>
          Import CSV
        </NMButton>
        <NMButton size="sm" variant="ghost" onClick={() => setPanel("optout")}>
          Registru opt-out
        </NMButton>
      </div>

      {panel === "new" && (
        <NewTargetForm
          onDone={(t) => {
            if (t) setTargets([t, ...targets.filter((x) => x.id !== t.id)]);
            setPanel("none");
          }}
        />
      )}
      {panel === "import" && <ImportForm onDone={() => setPanel("none")} />}
      {panel === "optout" && <OptOutForm onDone={() => setPanel("none")} />}

      {grouped.length === 0 ? (
        <p className="p-8 text-center font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Niciun cabinet țintă — adăugați manual sau importați o listă CJAS/ONRC.
        </p>
      ) : (
        grouped.map((group) => (
          <section key={group.status} className="grid gap-2">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
              {STATUS_LABEL[group.status]} ({group.items.length})
            </h2>
            <div className="grid gap-px border border-border-muted bg-border-muted">
              {group.items.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => openDetail(t.id)}
                  className="flex flex-wrap items-center justify-between gap-2 bg-card p-3 text-left hover:bg-surface-deep"
                >
                  <span className="grid gap-0.5">
                    <span className="text-sm">
                      {t.denumire}
                      {t.optedOut && (
                        <span className="ml-2 border border-danger px-1 font-mono text-[10px] uppercase text-danger">
                          opt-out
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-[11px] text-faint">
                      CUI {t.cui}
                      {t.judet ? ` · ${t.judet}` : ""}
                      {t.specialitate ? ` · ${t.specialitate}` : ""}
                      {t.inContractCnas ? " · CNAS" : ""}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {t.sursa}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))
      )}

      <NMDialog open={detail !== null} onOpenChange={(o) => !o && setDetail(null)}>
        <NMDialogContent className="sm:w-full sm:max-w-2xl">
          {detail && (
            <>
              <NMDialogHeader>
                <NMDialogTitle>
                  {detail.target.denumire}
                  {detail.target.optedOut && (
                    <span className="ml-2 border border-danger px-1 font-mono text-[10px] uppercase text-danger">
                      opt-out — contactare blocată
                    </span>
                  )}
                </NMDialogTitle>
              </NMDialogHeader>
              <div className="grid gap-4">
                <p className="font-mono text-[11px] text-faint">
                  CUI {detail.target.cui} · {detail.target.judet ?? "—"} ·{" "}
                  {detail.target.telefonReceptie ?? "fără telefon"} ·{" "}
                  {detail.target.emailCabinet ?? "fără email"}
                </p>
                <div className="flex flex-wrap gap-1">
                  {PIPELINE_STATUSES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={busy || s === detail.target.status}
                      onClick={() => handleStatus(detail.target.id, s)}
                      className={`border px-2 py-1 font-mono text-[11px] uppercase ${
                        s === detail.target.status
                          ? "border-primary bg-primary text-white"
                          : "border-border-muted hover:border-primary"
                      }`}
                    >
                      {STATUS_LABEL[s]}
                    </button>
                  ))}
                </div>
                <ActivityLog
                  detail={detail}
                  onLogged={() => refreshDetail(detail.target.id)}
                />
              </div>
            </>
          )}
        </NMDialogContent>
      </NMDialog>
    </div>
  );
}

function ActivityLog({
  detail,
  onLogged,
}: {
  detail: Detail;
  onLogged: () => void;
}) {
  const [summary, setSummary] = React.useState("");
  const [kind, setKind] = React.useState("nota");
  const [busy, setBusy] = React.useState(false);

  async function handleLog(e: React.FormEvent) {
    e.preventDefault();
    if (busy || summary.trim().length < 2) return;
    setBusy(true);
    try {
      const result = await logCampaignActivity({
        targetId: detail.target.id,
        kind: kind as never,
        summary,
      });
      if (!result.ok) return void notify.error(result.message);
      setSummary("");
      onLogged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2">
      <form onSubmit={handleLog} className="flex items-end gap-2">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          aria-label="Tipul activității"
          className="h-9 border border-border bg-background px-2 text-sm"
        >
          {["nota", "apel", "email", "intalnire", "demo"].map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <NMInput
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Rezumatul contactului / notei…"
          aria-label="Rezumatul activității"
        />
        <NMButton type="submit" size="sm" disabled={busy}>
          Adaugă
        </NMButton>
      </form>
      <ul className="grid max-h-64 gap-1 overflow-y-auto">
        {detail.activities.map((a, i) => (
          <li key={i} className="border border-border-muted p-2 text-sm">
            <span className="font-mono text-[10px] uppercase text-faint">
              {a.kind} · {a.actor} · {new Date(a.at).toLocaleString("ro-RO")}
            </span>
            <p>{a.summary}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewTargetForm({ onDone }: { onDone: (t: CabinetTarget | null) => void }) {
  const [form, setForm] = React.useState({
    denumire: "",
    cui: "",
    specialitate: "",
    judet: "",
    telefonReceptie: "",
    emailCabinet: "",
    sursa: "manual",
  });
  const [busy, setBusy] = React.useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result = await saveCampaignTarget({
        denumire: form.denumire,
        cui: form.cui,
        specialitate: form.specialitate || null,
        judet: form.judet || null,
        telefonReceptie: form.telefonReceptie || null,
        emailCabinet: form.emailCabinet || null,
        sursa: form.sursa,
      });
      if (!result.ok) return void notify.error(result.message);
      notify.success("Cabinetul a fost salvat.");
      onDone({
        id: result.id,
        denumire: form.denumire,
        cui: form.cui.toUpperCase(),
        specialitate: form.specialitate || null,
        judet: form.judet || null,
        oras: null,
        adresa: null,
        telefonReceptie: form.telefonReceptie || null,
        emailCabinet: form.emailCabinet || null,
        inContractCnas: null,
        sursa: form.sursa,
        status: "identificat",
        notes: null,
        optedOut: false,
      });
    } finally {
      setBusy(false);
    }
  }

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  return (
    <form onSubmit={handleSave} className="grid gap-3 border border-border-muted bg-card p-4 sm:grid-cols-2">
      <div className="grid gap-1">
        <NMLabel htmlFor="ct-den">Denumire (entitate)</NMLabel>
        <NMInput id="ct-den" value={form.denumire} onChange={set("denumire")} />
      </div>
      <div className="grid gap-1">
        <NMLabel htmlFor="ct-cui">CUI</NMLabel>
        <NMInput id="ct-cui" value={form.cui} onChange={set("cui")} />
      </div>
      <div className="grid gap-1">
        <NMLabel htmlFor="ct-spec">Specialitate</NMLabel>
        <NMInput id="ct-spec" value={form.specialitate} onChange={set("specialitate")} />
      </div>
      <div className="grid gap-1">
        <NMLabel htmlFor="ct-jud">Județ</NMLabel>
        <NMInput id="ct-jud" value={form.judet} onChange={set("judet")} />
      </div>
      <div className="grid gap-1">
        <NMLabel htmlFor="ct-tel">Telefon recepție (linia cabinetului)</NMLabel>
        <NMInput id="ct-tel" value={form.telefonReceptie} onChange={set("telefonReceptie")} />
      </div>
      <div className="grid gap-1">
        <NMLabel htmlFor="ct-email">Email cabinet (adresă de rol)</NMLabel>
        <NMInput id="ct-email" value={form.emailCabinet} onChange={set("emailCabinet")} />
      </div>
      <div className="flex items-end gap-2 sm:col-span-2">
        <NMButton type="submit" disabled={busy || !form.denumire || !form.cui}>
          Salvează
        </NMButton>
        <NMButton type="button" variant="ghost" onClick={() => onDone(null)}>
          Renunță
        </NMButton>
      </div>
    </form>
  );
}

function ImportForm({ onDone }: { onDone: () => void }) {
  const [csv, setCsv] = React.useState("");
  const [sursa, setSursa] = React.useState("cjas");
  const [busy, setBusy] = React.useState(false);

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result = await importCampaignTargets({ csv, sursa });
      if (!result.ok) return void notify.error(result.message);
      notify.success(
        `Import: ${result.created} noi, ${result.updated} actualizate, ${result.skipped} sărite.`,
      );
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleImport} className="grid gap-3 border border-border-muted bg-card p-4">
      <div className="grid gap-1">
        <NMLabel htmlFor="imp-csv">
          CSV (antet: denumire,cui,specialitate,judet,oras,adresa,telefon,email,cnas,sursa)
        </NMLabel>
        <NMTextarea
          id="imp-csv"
          rows={8}
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          className="font-mono text-xs"
        />
      </div>
      <div className="flex items-end gap-2">
        <div className="grid gap-1">
          <NMLabel htmlFor="imp-sursa">Sursa implicită</NMLabel>
          <NMInput id="imp-sursa" value={sursa} onChange={(e) => setSursa(e.target.value)} />
        </div>
        <NMButton type="submit" disabled={busy || csv.length < 10}>
          {busy ? "Se importă…" : "Importă"}
        </NMButton>
        <NMButton type="button" variant="ghost" onClick={onDone}>
          Renunță
        </NMButton>
      </div>
    </form>
  );
}

function OptOutForm({ onDone }: { onDone: () => void }) {
  const [kind, setKind] = React.useState<"cui" | "phone" | "email">("cui");
  const [value, setValue] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (busy || value.trim().length < 3) return;
    setBusy(true);
    try {
      const result = await registerOptOut({ kind, value, reason: reason || undefined });
      if (!result.ok) return void notify.error(result.message);
      notify.success("Înregistrat în registrul de opt-out (doar hash-ul valorii).");
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleAdd} className="grid gap-3 border border-border-muted bg-card p-4">
      <p className="text-sm text-muted-foreground">
        Registrul stochează DOAR hash-uri ale valorilor normalizate — blochează
        contactarea fără a păstra datele de contact. Ireversibil prin design.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as never)}
          aria-label="Tipul valorii"
          className="h-9 border border-border bg-background px-2 text-sm"
        >
          <option value="cui">CUI</option>
          <option value="phone">Telefon</option>
          <option value="email">Email</option>
        </select>
        <NMInput
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Valoarea de blocat…"
          aria-label="Valoarea de blocat"
        />
        <NMInput
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Motiv (opțional)"
          aria-label="Motivul opt-out"
        />
        <NMButton type="submit" disabled={busy}>
          Blochează
        </NMButton>
        <NMButton type="button" variant="ghost" onClick={onDone}>
          Închide
        </NMButton>
      </div>
    </form>
  );
}
