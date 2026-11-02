import { describe, expect, it } from "vitest";

import { callProvider, callWindow, JOIN_OPENS_MINUTES, roomEndsAt } from "@/features/telemedicine/call-window";

// When the way into a Teleconsultație is open (#253, Q-B4): from 10 minutes
// before until 30 minutes after the interval; the Whereby room lives as long.

const startsAt = new Date("2026-11-06T09:40:00Z");
const endsAt = new Date("2026-11-06T10:00:00Z");
const at = (iso: string) => new Date(iso);

describe("callWindow", () => {
  it("opens 10 minutes before", () => {
    expect(JOIN_OPENS_MINUTES).toBe(10);
    expect(callWindow({ startsAt, endsAt }, at("2026-11-06T09:29:59Z"))).toBe("early");
    expect(callWindow({ startsAt, endsAt }, at("2026-11-06T09:30:00Z"))).toBe("open");
  });

  it("stays open 30 minutes after the interval, then closes", () => {
    expect(callWindow({ startsAt, endsAt }, at("2026-11-06T10:29:59Z"))).toBe("open");
    expect(callWindow({ startsAt, endsAt }, at("2026-11-06T10:30:00Z"))).toBe("closed");
  });

  it("the room ends when the window closes", () => {
    expect(roomEndsAt({ endsAt })).toEqual(at("2026-11-06T10:30:00Z"));
  });
});

describe("callProvider", () => {
  it("uses Whereby when the key is set, outside the demo", () => {
    expect(callProvider({ demo: false, keyed: true, production: true })).toBe("whereby");
  });
  it("simulates on the demo and on a developer's machine", () => {
    expect(callProvider({ demo: true, keyed: true, production: true })).toBe("simulated");
    expect(callProvider({ demo: false, keyed: false, production: false })).toBe("simulated");
  });
  it("never gives a real patient a simulated call: production without a key has no call", () => {
    expect(callProvider({ demo: false, keyed: false, production: true })).toBeNull();
  });
});
