import { describe, expect, it } from "vitest";

import {
  DEMO_MAIL_DAILY_CAP,
  demoMailAddressAllowed,
  demoSubject,
} from "@/lib/demo/mail";

// Plan Pas 7: the demo sends the forms e-mail for real, so a prospect sees the
// whole flow, with no fixed list of addresses. Three guards instead.

describe("demo forms e-mail", () => {
  it("skips the seed addresses and any domain that cannot receive mail", () => {
    for (const to of [
      "ion.popescu@example.com",
      "a@sub.example.org",
      "x@example.net",
      "p@clinic.test",
      "p@foo.invalid",
      "p@foo.example",
      "p@localhost",
      "no-at-sign",
      "",
    ]) {
      expect(demoMailAddressAllowed(to), to).toBe(false);
    }
  });

  it("lets a real inbox through", () => {
    expect(demoMailAddressAllowed("prospect@gmail.com")).toBe(true);
    expect(demoMailAddressAllowed("Dr.Ana@Clinica-Ana.ro")).toBe(true);
  });

  it("marks every subject once", () => {
    expect(demoSubject("Cabinet: formulare")).toBe("[Demo] Cabinet: formulare");
    expect(demoSubject("[Demo] Cabinet: formulare")).toBe("[Demo] Cabinet: formulare");
  });

  it("caps each demo cabinet at 20 a day", () => {
    expect(DEMO_MAIL_DAILY_CAP).toBe(20);
  });
});
