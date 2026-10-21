import { describe, expect, it } from "vitest";

import { demoRequestSignals } from "@/features/platform/demoSchema";

// Baze de date → Cereri demo: the flags the team filters on. "Repetată" = the
// same email sent more than one request; "posibil duplicat" = another email
// shares the phone or the practice name.

const row = (id: string, email: string, phone: string | null, practiceName: string) => ({
  id,
  email,
  phone,
  practiceName,
});

describe("demoRequestSignals", () => {
  it("flags every request from an email that asked more than once", () => {
    const s = demoRequestSignals([
      row("a", "dr@x.ro", "0722 123 456", "Cabinet A"),
      row("b", "dr@x.ro", "0722 123 456", "Cabinet A"),
      row("c", "alt@y.ro", "0733 000 111", "Cabinet C"),
    ]);
    expect(s.get("a")).toEqual({ repeated: true, possibleDuplicate: false });
    expect(s.get("b")).toEqual({ repeated: true, possibleDuplicate: false });
    expect(s.get("c")).toEqual({ repeated: false, possibleDuplicate: false });
  });

  it("flags a different email with the same phone or the same practice name", () => {
    const s = demoRequestSignals([
      row("a", "unu@x.ro", "0722 123 456", "Cabinet Dr. Pop"),
      row("b", "doi@x.ro", "+40 722 123 456", "Alt nume"),
      row("c", "trei@x.ro", null, "  cabinet dr. pop "),
      row("d", "patru@x.ro", null, "Singur"),
    ]);
    expect(s.get("a")?.possibleDuplicate).toBe(true);
    expect(s.get("b")?.possibleDuplicate).toBe(true);
    expect(s.get("c")?.possibleDuplicate).toBe(true);
    expect(s.get("d")?.possibleDuplicate).toBe(false);
  });
});
