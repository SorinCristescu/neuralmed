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
  | "on_hold" // the doctor answered with a message («Întârzii 5 minute»)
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
  holdMessage: string | null;
  micOn: boolean;
  camOn: boolean;
  /** The connection is in trouble; it is being restored. */
  reconnecting: boolean;
  join: () => void;
  leave: () => void;
  toggleMic: () => void;
  toggleCam: () => void;
  admit: (participantId: string) => void;
  hold: (participantId: string, message: string) => void;
  endForAll: () => void;
};

export type CallProps = {
  /** The doctor: host of the room, sees the waiting room. */
  host: boolean;
  displayName: string;
  /** The other side's name, for the simulator and before Whereby names them. */
  remoteName: string;
  onIncident?: (kind: "reconnecting" | "reconnected") => void;
  children: React.ReactNode;
};

export const CallContext = React.createContext<CallApi | null>(null);

export function useCall(): CallApi {
  const call = React.useContext(CallContext);
  if (!call) throw new Error("useCall outside a call provider");
  return call;
}
