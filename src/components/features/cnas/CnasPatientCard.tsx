"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { NMField, NMInput } from "@/components/nm/input";
import { checkInsurance, checkReferral, getCnasSubmission } from "@/features/cnas/server/actions";
import type { SubmissionView } from "@/features/cnas/server/calls";
import type { InsuredResult } from "@/lib/cnas/insured";
import type { ReferralResult } from "@/lib/cnas/referral";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Patient page → CNAS (P2): insured status and incoming-referral lookup.
// The call goes out from the clinic computer holding the physician's token
// (docs/cnas-agent-protocol.md §10); here we start it and poll the answer.
//
// Rendered inside the practice-keyed page column, so state never crosses
// cabinets (AGENTS.md).

const FAILURES: Record<string, string> = {
  computer_offline: "Calculatorul cu tokenul nu este pornit.",
  timeout: "Calculatorul nu a răspuns la timp. Este tokenul conectat?",
  cnas_unauthorized:
    "CNAS a refuzat accesul (401): certificatul nu este înregistrat la casa de asigurări pentru acest CUI, a expirat, sau cheia de activare este greșită.",
  cnas_forbidden: "CNAS a refuzat operația (403): certificatul nu are drept pentru acest serviciu.",
  cnas_fault: "CNAS a răspuns cu o eroare.",
  cnas_malformed: "Răspunsul CNAS nu a putut fi citit.",
  transport_tls: "Conexiunea securizată cu CNAS a eșuat (TLS).",
  transport_timeout: "CNAS nu a răspuns la timp.",
  transport_dns: "Serverul CNAS nu a putut fi găsit. Verificați internetul pe calculator.",
  transport_refused: "Serverul CNAS a refuzat conexiunea.",
  licence_missing: "Lipsește cheia de activare CAS pe calculator.",
  cert_not_found: "Tokenul nu este conectat la calculator.",
  pin_cancelled: "Introducerea PIN-ului a fost anulată.",
  pin_incorrect: "PIN-ul tokenului este greșit.",
};

const INSURED_LABEL: Record<string, { text: string; tone: "good" | "bad" | "neutral" }> = {
  insured: { text: "Asigurat", tone: "good" },
  not_insured: { text: "Neasigurat", tone: "bad" },
  deceased: { text: "Decedat (conform CNAS)", tone: "bad" },
  unknown_person: { text: "Persoană necunoscută în SIUI", tone: "neutral" },
  error: { text: "CNAS a semnalat o eroare", tone: "neutral" },
};

async function poll(submissionId: string): Promise<SubmissionView | null> {
  // Up to ~2.5 min: the first CNAS call of the day may wait for the token PIN.
  for (let i = 0; i < 100; i++) {
    await new Promise((r) => setTimeout(r, 1_500));
    const s = await getCnasSubmission(submissionId);
    if (!s) return null;
    if (s.status === "answered" || s.status === "failed" || s.status === "expired") return s;
  }
  return null;
}

function failureText(s: SubmissionView | null, result?: { ok: false; message: string }): string {
  if (!s) return "Verificarea nu s-a finalizat. Încercați din nou.";
  const base = FAILURES[s.errorCode ?? ""] ?? "Verificarea a eșuat.";
  return result && !result.ok && result.message ? `${base} ${result.message}` : base;
}

export function CnasPatientCard({ patientId }: { patientId: string }) {
  const [busy, setBusy] = React.useState<"insured" | "referral" | null>(null);
  const [insured, setInsured] = React.useState<{ at: string; result: InsuredResult } | null>(null);
  const [referral, setReferral] = React.useState<ReferralResult | null>(null);
  const [showReferral, setShowReferral] = React.useState(false);
  const [form, setForm] = React.useState({ kind: "clinic" as "clinic" | "lab", serial: "", number: "", stencil: "" });

  async function runInsured() {
    setBusy("insured");
    try {
      const r = await checkInsurance(patientId);
      if (!r.ok) return notify.error(r.error);
      if (!r.delivered) return notify.error(FAILURES.computer_offline);
      const s = await poll(r.submissionId);
      const result = s?.result as InsuredResult | null;
      if (s?.status === "answered" && result?.ok) {
        setInsured({ at: s.answeredAt ?? new Date().toISOString(), result });
      } else {
        notify.error(failureText(s, result && !result.ok ? result : undefined));
      }
    } finally {
      setBusy(null);
    }
  }

  async function runReferral(e: React.FormEvent) {
    e.preventDefault();
    setBusy("referral");
    setReferral(null);
    try {
      const r = await checkReferral({ patientId, ...form });
      if (!r.ok) return notify.error(r.error);
      if (!r.delivered) return notify.error(FAILURES.computer_offline);
      const s = await poll(r.submissionId);
      const result = s?.result as ReferralResult | null;
      if (s?.status === "answered" && result?.ok) setReferral(result);
      else notify.error(failureText(s, result && !result.ok ? result : undefined));
    } finally {
      setBusy(null);
    }
  }

  const label = insured?.result.ok ? INSURED_LABEL[insured.result.status] : null;

  return (
    <section className="grid gap-4 border border-border-muted bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          CNAS
        </h2>
        <div className="flex flex-wrap gap-2">
          <NMButton
            size="sm"
            variant="ghost"
            disabled={busy !== null}
            onClick={runInsured}
            hint="Întreabă CNAS dacă pacientul e asigurat azi, după CNP"
          >
            {busy === "insured" ? "Se verifică…" : "Verifică asigurarea"}
          </NMButton>
          <NMButton
            size="sm"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => setShowReferral((v) => !v)}
            hint="Completați seria și numărul biletului, ca să-l verificați la CNAS"
          >
            Verifică bilet de trimitere
          </NMButton>
        </div>
      </div>

      {insured && label && insured.result.ok && (
        <div className="grid gap-1" role="status">
          <p className="flex items-center gap-2 text-sm">
            <span
              aria-hidden
              className={cn(
                "size-2 rounded-full",
                label.tone === "good" ? "bg-success" : label.tone === "bad" ? "bg-destructive" : "bg-faint",
              )}
            />
            <span className="font-medium">{label.text}</span>
            <span className="text-muted-foreground">
              · verificat {new Date(insured.at).toLocaleString("ro-RO")}
            </span>
          </p>
          {insured.result.categories.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Categorie: {insured.result.categories.map((c) => c.code).join(", ")}
            </p>
          )}
          {insured.result.cid && (
            <p className="font-mono text-xs text-muted-foreground">CID {insured.result.cid}</p>
          )}
        </div>
      )}

      {showReferral && (
        <form onSubmit={runReferral} className="grid gap-3 border-t border-border-muted pt-4">
          <div className="flex gap-4 text-sm">
            {(["clinic", "lab"] as const).map((k) => (
              <label key={k} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="referral-kind"
                  checked={form.kind === k}
                  onChange={() => setForm((f) => ({ ...f, kind: k }))}
                />
                {k === "clinic" ? "Specialitate clinică" : "Laborator"}
              </label>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <NMField label="Serie" htmlFor="ref-serial">
              <NMInput
                id="ref-serial"
                value={form.serial}
                onChange={(e) => setForm((f) => ({ ...f, serial: e.target.value }))}
                className="font-mono uppercase"
              />
            </NMField>
            <NMField label="Număr" htmlFor="ref-number">
              <NMInput
                id="ref-number"
                value={form.number}
                inputMode="numeric"
                onChange={(e) => setForm((f) => ({ ...f, number: e.target.value }))}
                className="font-mono"
              />
            </NMField>
            <NMField label="Parafa medicului trimițător" htmlFor="ref-stencil">
              <NMInput
                id="ref-stencil"
                value={form.stencil}
                maxLength={10}
                onChange={(e) => setForm((f) => ({ ...f, stencil: e.target.value }))}
                className="font-mono uppercase"
              />
            </NMField>
          </div>
          <NMButton
            type="submit"
            size="sm"
            disabled={busy !== null}
            className="w-fit"
            hint="Întreabă CNAS dacă biletul e valid și neconsumat"
          >
            {busy === "referral" ? "Se verifică…" : "Verifică la CNAS"}
          </NMButton>
          {referral?.ok && (
            <div className="grid gap-1 text-sm" role="status">
              <p className="font-medium">
                {referral.valid
                  ? "Bilet valid"
                  : referral.referral
                    ? "Biletul există, dar nu corespunde datelor introduse"
                    : "Bilet negăsit"}
              </p>
              {referral.referral && (
                <p className="text-muted-foreground">
                  Emis {referral.referral.issueDate} de parafa {referral.referral.stencilNo}
                  {referral.referral.specialty ? ` (${referral.referral.specialty})` : ""}
                  {referral.referral.diagnostic ? ` · diagnostic ${referral.referral.diagnostic}` : ""}
                </p>
              )}
              {referral.errors.map((e, i) => (
                <p key={i} className={e.type === "error" ? "text-destructive" : "text-muted-foreground"}>
                  {e.code}: {e.text}
                </p>
              ))}
            </div>
          )}
        </form>
      )}
    </section>
  );
}
