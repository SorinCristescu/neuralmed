"use client";

import * as React from "react";
import { useRoomConnection, WherebyProvider } from "@whereby.com/browser-sdk/react";

import { CallContext, useConnectionLost, type CallApi, type CallProps, type CallStatus } from "./call-context";

// The call on Whereby (#253; docs.whereby.com/reference/react-hooks-reference).
// The room is locked: the patient knocks and waits (Q-B6); the doctor, host
// through the roomKey of their URL, sees the waiting room and lets them in.
// (The doctor's quick messages go through our server, so they reach the
// patient before the doctor is in the room: call.ts sendQuickMessage.)
// Connection trouble is reported as an incident for the journal, and lost
// after 60 s (Q-C7).

const STATUS: Record<string, CallStatus> = {
  ready: "idle",
  connecting: "connecting",
  connected: "connected",
  room_locked: "knocking",
  knocking: "knocking",
  knock_on_hold: "on_hold",
  knock_rejected: "rejected",
  kicked: "ended",
  leaving: "left",
  left: "left",
  disconnected: "error",
  // The SDK restoring the connection on its own: still the call.
  reconnecting: "connected",
};

function Room({ roomUrl, host, displayName, remoteName, onIncident, children }: CallProps & { roomUrl: string }) {
  const { url, roomKey } = React.useMemo(() => {
    const u = new URL(roomUrl);
    const key = u.searchParams.get("roomKey");
    u.search = "";
    return { url: u.toString(), roomKey: key ?? undefined };
  }, [roomUrl]);
  const { state, actions, events } = useRoomConnection(url, {
    localMediaOptions: { audio: true, video: true },
    displayName,
    ...(roomKey ? { roomKey } : {}),
  });
  const [signalTrouble, setSignalTrouble] = React.useState(false);
  const raw = state.connectionStatus as string;
  const reconnecting = signalTrouble || raw === "reconnecting";
  const { lost, dismiss } = useConnectionLost(reconnecting, onIncident);

  // A locked room answers the patient's join with «room_locked»: knock. A
  // knock made before the doctor is in may not reach them, so while nobody
  // has answered, knock again every 15 s (an answer — on hold or rejected —
  // stops it).
  React.useEffect(() => {
    if (host) return;
    if (raw === "room_locked") actions.knock();
    if (raw !== "knocking") return;
    const t = window.setInterval(() => actions.knock(), 15_000);
    return () => window.clearInterval(t);
  }, [raw, host, actions]);

  React.useEffect(() => {
    if (!events) return;
    const trouble = () => {
      setSignalTrouble(true);
      onIncident?.("reconnecting");
    };
    const ok = () => {
      setSignalTrouble((was) => {
        if (was) onIncident?.("reconnected");
        return false;
      });
    };
    events.on("signalTrouble", trouble);
    events.on("signalOk", ok);
    return () => {
      events.off("signalTrouble", trouble);
      events.off("signalOk", ok);
    };
  }, [events, onIncident]);

  const remote = state.remoteParticipants[0];
  const api: CallApi = {
    status: STATUS[raw] ?? "connecting",
    local: state.localParticipant?.stream ?? null,
    remote: remote?.stream ?? null,
    remoteName: remote?.displayName || remoteName,
    // The patient knocks again every 15 s and the SDK lists each knock: one entry per participant.
    waiting: [...new Map(state.waitingParticipants.map((w) => [w.id, { id: w.id, name: w.displayName || remoteName }])).values()],
    micOn: state.localParticipant?.isAudioEnabled ?? false,
    camOn: state.localParticipant?.isVideoEnabled ?? false,
    reconnecting,
    lost,
    dismissLost: dismiss,
    join: () => void actions.joinRoom().catch(() => undefined),
    leave: () => actions.leaveRoom(),
    toggleMic: () => actions.toggleMicrophone(),
    toggleCam: () => actions.toggleCamera(),
    admit: (id) => actions.acceptWaitingParticipant(id),
    endForAll: () => actions.endMeeting(),
  };
  return <CallContext.Provider value={api}>{children}</CallContext.Provider>;
}

export default function WherebyCall(props: CallProps & { roomUrl: string }) {
  return (
    <WherebyProvider>
      <Room {...props} />
    </WherebyProvider>
  );
}
