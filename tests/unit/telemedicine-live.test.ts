import { describe, expect, it } from "vitest";

import {
  isQuickMessage,
  liveState,
  QUICK_MESSAGES,
  quickMessageText,
  waitedMinutes,
} from "@/features/telemedicine/live";

// The live state of a Teleconsultație (#253, 5.4b; Q-C2, Q-D3): what Azi, the
// calendar and the bell show, from the patient's heartbeat (every 15 s) and
// the call's milestones. And the doctor's quick messages (Q-C5).

const now = new Date("2026-11-06T09:45:00Z");
const ago = (s: number) => new Date(now.getTime() - s * 1000);
const none = { patientLastSeenAt: null, admittedAt: null, endedAt: null };

describe("liveState", () => {
  it("is nothing until the patient's page reports in", () => {
    expect(liveState(none, now)).toBeNull();
  });
  it("is «waiting» while the page reports and nobody let the patient in", () => {
    expect(liveState({ ...none, patientLastSeenAt: ago(10) }, now)).toBe("waiting");
  });
  it("is «in_call» once admitted, while the page still reports", () => {
    expect(liveState({ ...none, patientLastSeenAt: ago(10), admittedAt: ago(60) }, now)).toBe("in_call");
  });
  it("forgets a patient whose page went quiet (closed the tab)", () => {
    expect(liveState({ ...none, patientLastSeenAt: ago(41) }, now)).toBeNull();
  });
  it("is «ended» after the doctor closed it, whatever the heartbeat says", () => {
    expect(liveState({ patientLastSeenAt: ago(5), admittedAt: ago(600), endedAt: ago(1) }, now)).toBe("ended");
  });
});

describe("waitedMinutes", () => {
  it("counts whole minutes, at least 1", () => {
    expect(waitedMinutes(ago(20), now)).toBe(1);
    expect(waitedMinutes(ago(185), now)).toBe(3);
  });
});

describe("quick messages", () => {
  it("are the three of Q-C5, by key", () => {
    expect(Object.values(QUICK_MESSAGES)).toEqual([
      "Întârzii 5 minute.",
      "Vă primesc imediat.",
      "Vă rog să reîncercați conexiunea.",
    ]);
    expect(isQuickMessage("late5")).toBe(true);
    expect(isQuickMessage("Orice text")).toBe(false);
  });
  it("show for 15 minutes after they are sent", () => {
    expect(quickMessageText({ key: "soon", at: ago(60) }, now)).toBe("Vă primesc imediat.");
    expect(quickMessageText({ key: "soon", at: ago(15 * 60 + 1) }, now)).toBeNull();
    expect(quickMessageText({ key: null, at: null }, now)).toBeNull();
  });
});
