"use client";

import * as React from "react";

import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import { KioskScanner } from "@/components/features/kiosk/KioskScanner";
import { NMButton } from "@/components/nm/button";
import { NMField, NMInput } from "@/components/nm/input";
import {
  completeForm,
  enrol,
  keepAlive,
  kioskPoll,
  scanCode,
  type KioskState,
} from "@/app/(kiosk)/kiosk/actions";
import { notify } from "@/lib/toast";

// The kiosk tablet (W11 UI, plan phase E). One component, four states.
//
// ⚠️ NO CLIENT PERSISTENCE OF ANY KIND. No localStorage, no sessionStorage, no
// IndexedDB, no service worker. Form state is React state and dies with the
// tree. §6.5 step 4 requires that no patient data remains on the device
// between sessions, and the only way to be sure is never to write any.
//
// 🔴 THE HEARTBEAT IS ON INPUT, NOT ON THE POLL. Wiring keepAlive() to the
// poll timer would report activity while nobody is touching the tablet, and
// the inactivity auto-lock would never fire. That is the easiest bug to ship
// on this surface, so the two timers are kept visibly apart below.

const POLL_MS = 10_000;
const HEARTBEAT_THROTTLE_MS = 15_000;

export function KioskSurface({ initial }: { initial: KioskState }) {
  const [state, setState] = React.useState<KioskState>(initial);
  const [token, setToken] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [active, setActive] = React.useState<string | null>(null);
  // The Aparținător's declaration (#46), ticked afresh for each consent.
  const [declared, setDeclared] = React.useState(false);
  const [scanning, setScanning] = React.useState(false);
  const [scanError, setScanError] = React.useState<string | null>(null);
  const lastBeat = React.useRef(0);

  // ── The poll. Reads only; never touches the session. ──────────────────────
  React.useEffect(() => {
    let alive = true;
    const tick = async () => {
      const next = await kioskPoll().catch(() => null);
      if (alive && next) setState(next);
    };
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  // ── The heartbeat. Real input only, throttled. ────────────────────────────
  const beat = React.useCallback(() => {
    const now = Date.now();
    if (now - lastBeat.current < HEARTBEAT_THROTTLE_MS) return;
    lastBeat.current = now;
    void keepAlive();
  }, []);

  async function handleEnrol(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const result = await enrol({ token });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      setToken("");
      // Full reload rather than a state update: enrolment sets a cookie, and
      // the next render must read it server-side.
      window.location.replace("/kiosk");
    } finally {
      setPending(false);
    }
  }

  async function handleComplete(
    assignmentId: string,
    isConsent: boolean,
    values: Record<string, unknown>,
  ) {
    if (pending) return;
    setPending(true);
    try {
      const result = await completeForm({
        assignmentId,
        values,
        // 🔴 Always "patient" from this button. §6.5: assisted completion never
        // applies to consent, and the tablet has no way to prove who is
        // holding it — so it never claims staff assistance on its own.
        completedBy: "patient",
        guardianDeclared: isConsent ? declared : undefined,
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success(
        isConsent ? "Consimțământul a fost înregistrat." : "Formular completat.",
      );
      setActive(null);
      setDeclared(false);
      const next = await kioskPoll().catch(() => null);
      if (next) setState(next);
    } finally {
      setPending(false);
    }
  }

  // «Scanează codul»: the server checks the code and opens the session; the
  // tablet only learns the outcome, then reads its state like after a poll.
  const handleScanned = React.useCallback(async (text: string) => {
    setScanning(false);
    setPending(true);
    try {
      const result = await scanCode({ text });
      if (!result.ok) {
        setScanError(result.error.message);
        return;
      }
      setScanError(null);
      const next = await kioskPoll().catch(() => null);
      if (next) setState(next);
    } finally {
      setPending(false);
    }
  }, []);

  // ── Unenrolled ────────────────────────────────────────────────────────────
  if (state.state === "unenrolled") {
    return (
      <form
        onSubmit={handleEnrol}
        className="grid gap-4 border border-border-muted bg-card p-8"
      >
        <h1 className="font-sans text-xl font-bold tracking-tight">
          Configurare dispozitiv
        </h1>
        <p className="text-sm text-muted-foreground">
          Introduceți codul primit de la recepție. Se face o singură dată.
        </p>
        <NMField label="Cod dispozitiv" htmlFor="kiosk-token">
          <NMInput
            id="kiosk-token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            autoComplete="off"
            required
          />
        </NMField>
        <NMButton type="submit" disabled={pending}>
          {pending ? "Se configurează…" : "Configurează"}
        </NMButton>
      </form>
    );
  }

  // ── Idle — the neutral screen (§6.5 step 4) ───────────────────────────────
  if (state.state === "idle") {
    if (scanning) {
      return (
        <div className="grid gap-4 border border-border-muted bg-card p-8">
          <h1 className="font-sans text-xl font-bold tracking-tight">
            Scanați codul
          </h1>
          <KioskScanner onScanned={handleScanned} onCancel={() => setScanning(false)} />
        </div>
      );
    }
    return (
      <div className="grid gap-4 border border-border-muted bg-card p-12 text-center">
        {/* Glyph + colour, and NOTHING else: no patient name, no queue, no
            trace of who used the tablet last. */}
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
          <span aria-hidden>○</span> Pregătit
        </p>
        <p className="text-sm text-muted-foreground">
          Aveți un cod QR de la cabinet, pe email sau pe ecranul recepției?
          Scanați-l aici ca să completați formularele.
        </p>
        {scanError && (
          <p role="alert" className="text-sm text-warning">
            {scanError}
          </p>
        )}
        <NMButton
          type="button"
          size="bar"
          disabled={pending}
          onClick={() => {
            setScanError(null);
            setScanning(true);
          }}
        >
          {pending ? "Se verifică…" : "Scanează codul"}
        </NMButton>
      </div>
    );
  }

  // ── Locked — inactivity auto-lock (§6.5 step 3) ───────────────────────────
  if (state.state === "locked") {
    return (
      <div className="grid gap-3 border border-border-muted bg-card p-12 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-warning">
          <span aria-hidden>▲</span> Sesiune blocată
        </p>
        {/* No name, no form titles, nothing identifying — a locked tablet that
            still shows who is using it is not locked. */}
        <p className="text-sm text-muted-foreground">
          Sesiunea a fost blocată din inactivitate. Adresați-vă recepției
          pentru a continua.
        </p>
      </div>
    );
  }

  // ── Live ──────────────────────────────────────────────────────────────────
  const minutes = Math.ceil(state.secondsLeft / 60);
  const openForm = state.forms.find((f) => f.id === active) ?? null;

  // One form at a time. A consent is something you read and agree to, and
  // stacking several onto one scrolling page is how people tap through without
  // reading — the same reason the invitation link works this way.
  if (openForm) {
    const needsDeclaration = openForm.isConsent && Boolean(state.guardianDeclaration);
    return (
      <div className="grid gap-6" onPointerDown={beat} onKeyDown={beat}>
        <header className="grid gap-1">
          <h1 className="font-sans text-xl font-bold tracking-tight">
            {openForm.title}
          </h1>
          {openForm.isConsent && (
            // §6.5: "Consent on a kiosk is still consent" — the patient acts
            // personally, and is told so; a minor's Aparținător signs for
            // them (#40).
            <p className="font-mono text-xs text-faint">
              {state.forChild
                ? "Se semnează de aparținător. Citiți textul înainte de a fi de acord."
                : "Se semnează personal de dumneavoastră. Citiți textul înainte de a fi de acord."}
            </p>
          )}
        </header>

        {needsDeclaration && (
          // #46: the Aparținător declares they sign in the minor's name.
          <label className="flex items-start gap-3 border border-border bg-surface p-4 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-5 shrink-0 accent-primary"
              checked={declared}
              onChange={(e) => setDeclared(e.target.checked)}
            />
            <span>{state.guardianDeclaration}</span>
          </label>
        )}

        <FormRenderer
          schema={openForm.schema}
          onSubmit={(values) => handleComplete(openForm.id, openForm.isConsent, values)}
          submitLabel={openForm.isConsent ? "Sunt de acord" : "Trimite"}
          disabled={pending || (needsDeclaration && !declared)}
          idPrefix={openForm.id}
        />

        <button
          type="button"
          onClick={() => {
            setActive(null);
            setDeclared(false);
          }}
          className="justify-self-start font-mono text-xs text-faint underline"
        >
          Înapoi la listă
        </button>
      </div>
    );
  }

  return (
    <div
      className="grid gap-6"
      // Real interaction — this is what keeps the session awake.
      onPointerDown={beat}
      onKeyDown={beat}
    >
      <header className="flex items-center justify-between gap-4">
        <h1 className="font-sans text-xl font-bold tracking-tight">
          {state.forChild ? `Formularele pentru ${state.forChild}` : "Formularele dumneavoastră"}
        </h1>
        <span className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
          {state.secondsLeft > 0 ? `~${minutes} min` : "Se verifică…"}
        </span>
      </header>

      <ul className="grid gap-px border border-border-muted bg-border-muted">
        {state.forms.map((f) => (
          <li
            key={f.id}
            className="flex flex-wrap items-center justify-between gap-4 bg-card p-4"
          >
            <span className="grid min-w-0 gap-0.5">
              <span className="truncate font-mono text-sm">{f.title}</span>
              <span className="font-mono text-xs text-faint">
                {f.isConsent
                  ? state.forChild
                    ? "Consimțământ · se semnează de aparținător"
                    : "Consimțământ · se semnează personal de dumneavoastră"
                  : "Formular"}
              </span>
            </span>
            <NMButton
              type="button"
              size="sm"
              onClick={() => setActive(f.id)}
              disabled={pending}
            >
              Completează
            </NMButton>
          </li>
        ))}
      </ul>

      <p className="text-xs text-faint">
        Când terminați, înapoiați tableta recepției.
      </p>
    </div>
  );
}
