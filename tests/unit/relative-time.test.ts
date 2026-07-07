import { describe, expect, it } from "vitest";

import { relativeTimeRo } from "@/lib/time/relative";

describe("relativeTimeRo", () => {
  const now = new Date("2026-07-07T12:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);

  const H = 60 * 60_000;
  const D = 24 * H;

  it("buckets seconds/minutes/hours/days with Romanian plurals", () => {
    expect(relativeTimeRo(ago(5_000), now)).toBe("chiar acum");
    expect(relativeTimeRo(ago(3 * 60_000), now)).toBe("acum 3 min");
    expect(relativeTimeRo(ago(H), now)).toBe("acum 1 oră");
    expect(relativeTimeRo(ago(5 * H), now)).toBe("acum 5 ore");
    expect(relativeTimeRo(ago(D), now)).toBe("acum 1 zi");
    expect(relativeTimeRo(ago(3 * D), now)).toBe("acum 3 zile");
  });

  it("inserts the Romanian 'de' linker from 20 upward", () => {
    expect(relativeTimeRo(ago(20 * H), now)).toBe("acum 20 de ore");
    expect(relativeTimeRo(ago(23 * H), now)).toBe("acum 23 de ore");
    expect(relativeTimeRo(ago(21 * D), now)).toBe("acum 21 de zile");
    // 19 stays without "de".
    expect(relativeTimeRo(ago(19 * H), now)).toBe("acum 19 ore");
  });

  it("never returns a negative age for a future/just-now timestamp", () => {
    expect(relativeTimeRo(new Date(now.getTime() + 10_000), now)).toBe(
      "chiar acum",
    );
  });
});
