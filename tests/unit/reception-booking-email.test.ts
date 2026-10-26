import { describe, expect, it } from "vitest";

import { bookingEmailBlock, parseBookingEmail } from "@/features/reception/bookingEmail";

// Ticket #76: on the phone the Recepția AI asks the email at the booking and
// spells it back; stage_booking takes it. The rule is a code-owned prompt
// block, so an edited voice addendum cannot drop it.

describe("bookingEmailBlock", () => {
  it("a new caller is asked the email before stage_booking, spelled back letter by letter", () => {
    const block = bookingEmailBlock(null);
    expect(block).toContain("EMAILUL LA PROGRAMARE");
    expect(block).toContain("înainte de stage_booking");
    expect(block).toContain("literă cu literă");
    expect(block).toContain("câmpul email al stage_booking");
    // Never blocks the booking.
    expect(block).toContain("fără email");
    expect(block).toContain("Nu este nicio problemă");
  });

  it("a known caller with an email on the Fișă is not asked for it", () => {
    const block = bookingEmailBlock({ hasEmail: true });
    expect(block).toContain("are deja email în fișă");
    expect(block).toMatch(/NU i-l cere/);
  });

  it("a known caller without one is asked, without the promise of a confirmation on it", () => {
    const block = bookingEmailBlock({ hasEmail: false });
    expect(block).not.toContain("are deja email în fișă");
    expect(block).toContain("are deja fișă, fără email");
    expect(block).toContain("Colegii de la recepție o vor confirma");
    expect(block).toContain("NU-i promite că primește confirmarea pe email");
    expect(block).toContain("înainte de stage_booking");
  });

  it("takes precedence over the other email rules, and leaves moves and cancellations alone", () => {
    const block = bookingEmailBlock(null);
    expect(block).toContain("prioritate");
    expect(block).toMatch(/mutare sau (o )?anulare/);
  });
});

describe("parseBookingEmail", () => {
  it("no address is a booking without email", () => {
    expect(parseBookingEmail(undefined)).toEqual({ email: null });
    expect(parseBookingEmail("  ")).toEqual({ email: null });
  });

  it("normalises a written address", () => {
    expect(parseBookingEmail(" Ion.Pop@Gmail.com ")).toEqual({ email: "ion.pop@gmail.com" });
  });

  it("an address as dictated, not written, goes back to the model to ask again", () => {
    const parsed = parseBookingEmail("ion punct pop a rond gmail");
    expect(parsed).toHaveProperty("error");
    expect((parsed as { error: string }).error).toContain("literă cu literă");
    expect((parsed as { error: string }).error).toContain("fără email");
  });
});
