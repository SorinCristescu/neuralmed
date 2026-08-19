"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import { NMField, NMInput } from "@/components/nm/input";
import {
  completeForm,
  enrol,
  keepAlive,
  kioskPoll,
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

  async function handleComplete(assignmentId: string, isConsent: boolean) {
    if (pending) return;
    setPending(true);
    try {
      const result = await completeForm({
        assignmentId,
        // 🔴 Always "patient" from this button. §6.5: assisted completion never
        // applies to consent, and the tablet has no way to prove who is
        // holding it — so it never claims staff assistance on its own.
        completedBy: "patient",
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success(
        isConsent ? "Consimțământul a fost înregistrat." : "Formular completat.",
      );
      const next = await kioskPoll().catch(() => null);
      if (next) setState(next);
    } finally {
      setPending(false);
    }
  }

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
    return (
      <div className="grid gap-2 border border-border-muted bg-card p-12 text-center">
        {/* Glyph + colour, and NOTHING else: no patient name, no queue, no
            trace of who used the tablet last. */}
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
          <span aria-hidden>○</span> Pregătit
        </p>
        <p className="text-sm text-muted-foreground">
          Predați tableta unui pacient de la recepție.
        </p>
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
  return (
    <div
      className="grid gap-6"
      // Real interaction — this is what keeps the session awake.
      onPointerDown={beat}
      onKeyDown={beat}
    >
      <header className="flex items-center justify-between gap-4">
        <h1 className="font-sans text-xl font-bold tracking-tight">
          Formularele dumneavoastră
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
              <span className="truncate font-mono text-sm">
                {f.isConsent ? "Consimțământ" : "Formular"}
              </span>
              {f.isConsent ? (
                // §6.5: "Consent on a kiosk is still consent" — the patient
                // acts personally, and is told so.
                <span className="font-mono text-xs text-faint">
                  Se semnează personal de dumneavoastră.
                </span>
              ) : null}
            </span>
            <NMButton
              type="button"
              size="sm"
              onClick={() => handleComplete(f.id, f.isConsent)}
              disabled={pending}
            >
              {pending ? "Se salvează…" : "Am completat"}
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
