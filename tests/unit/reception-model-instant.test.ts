import { describe, expect, it } from "vitest";

import { parseModelInstant } from "@/lib/modelInstant";

// The Recepția AI's model writes the time the patient agreed to. Its UTC
// offsets are not to be trusted: on 26 Oct 2026, the day after Romania went
// back to +02:00, a live demo call staged "2026-10-27T15:30:00+03:00" for the
// 15:30 slot it had just offered — 14:30 in Bucharest, a taken slot, and the
// call looped on «Intervalul tocmai a fost ocupat».

const iso = (value: string) => parseModelInstant(value).toISOString();

describe("parseModelInstant", () => {
  it("reads a summer offset on a winter day as Bucharest wall time (the live bug)", () => {
    expect(iso("2026-10-27T15:30:00+03:00")).toBe("2026-10-27T13:30:00.000Z");
  });

  it("reads a winter offset on a summer day as Bucharest wall time", () => {
    expect(iso("2026-07-15T15:30:00+02:00")).toBe("2026-07-15T12:30:00.000Z");
  });

  it("keeps a correct offset as it is", () => {
    expect(iso("2026-10-27T15:30:00+02:00")).toBe("2026-10-27T13:30:00.000Z");
    expect(iso("2026-07-15T15:30:00+03:00")).toBe("2026-07-15T12:30:00.000Z");
  });

  it("reads a time without an offset as Bucharest wall time", () => {
    expect(iso("2026-10-27T15:30:00")).toBe("2026-10-27T13:30:00.000Z");
    expect(iso("2026-10-27T15:30")).toBe("2026-10-27T13:30:00.000Z");
  });

  it("keeps a UTC stamp copied from check_availability as that instant", () => {
    expect(iso("2026-10-27T13:30:00.000Z")).toBe("2026-10-27T13:30:00.000Z");
    expect(iso("2026-10-27T13:30:00Z")).toBe("2026-10-27T13:30:00.000Z");
  });

  it("returns an invalid date for something that is not a time", () => {
    expect(Number.isNaN(parseModelInstant("mâine la 15").getTime())).toBe(true);
  });
});

describe("parseModelInstant: a day without a time", () => {
  it("is that day's Bucharest midnight", () => {
    // Winter: +02:00. The day Romania went back (25 Oct) still began at +03:00.
    expect(iso("2026-10-27")).toBe("2026-10-26T22:00:00.000Z");
    expect(iso("2026-10-25")).toBe("2026-10-24T21:00:00.000Z");
  });
});
