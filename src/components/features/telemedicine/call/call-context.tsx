"use client";

import * as React from "react";

// One interface for a Teleconsultație's call (#253), whatever plays it:
// Whereby (WherebyCall) or the simulator (SimulatedCall: the demo, and a
// machine without a Whereby key). The patient's page and the doctor's panel
// read only this, so the screens are the same in both.

export type CallStatus =
  | "idle" // not joined yet
  | "connecting"
  | "knocking" // in the waiting room, the doctor has not answered
  | "on_hold" // the doctor put the knock on hold (Whereby)
  | "rejected"
  | "connected"
  | "left"
  | "ended" // the doctor closed the call for everyone
  | "error";

export type CallApi = {
  status: CallStatus;
  local: MediaStream | null;
  remote: MediaStream | null;
  remoteName: string | null;
  /** The doctor's view of the waiting room. */
  waiting: { id: string; name: string }[];
  micOn: boolean;
  camOn: boolean;
  /** The connection is in trouble; it is being restored. */
  reconnecting: boolean;
  /** Still not restored after 60 s (Q-C7): the doctor decides. */
  lost: boolean;
  dismissLost: () => void;
  join: () => void;
  leave: () => void;
  toggleMic: () => void;
  toggleCam: () => void;
  admit: (participantId: string) => void;
  endForAll: () => void;
};

export type CallProps = {
  /** The doctor: host of the room, sees the waiting room. */
  host: boolean;
  displayName: string;
  /** The other side's name, for the simulator and before Whereby names them. */
  remoteName: string;
  onIncident?: (kind: CallIncident) => void;
  children: React.ReactNode;
};

export type CallIncident = "reconnecting" | "reconnected" | "connection_lost";

/** How long the call reconnects on its own before the loss is reported (Q-C7). */
export const LOST_AFTER_MS = 60_000;

/**
 * 60 s into a reconnection, the connection counts as lost: reported once as
 * «connection_lost» for the journal. Clears when the connection is back or
 * when dismissed («Mai aștept»).
 */
export function useConnectionLost(
  reconnecting: boolean,
  onIncident?: (kind: CallIncident) => void,
): { lost: boolean; dismiss: () => void } {
  const [lost, setLost] = React.useState(false);
  const report = React.useRef(onIncident);
  React.useEffect(() => {
    report.current = onIncident;
  });
  React.useEffect(() => {
    if (!reconnecting) return;
    const t = window.setTimeout(() => {
      setLost(true);
      report.current?.("connection_lost");
    }, LOST_AFTER_MS);
    // The connection is back (or the call is gone): the loss is over.
    return () => {
      window.clearTimeout(t);
      setLost(false);
    };
  }, [reconnecting]);
  return { lost, dismiss: React.useCallback(() => setLost(false), []) };
}

export const CallContext = React.createContext<CallApi | null>(null);

export function useCall(): CallApi {
  const call = React.useContext(CallContext);
  if (!call) throw new Error("useCall outside a call provider");
  return call;
}
