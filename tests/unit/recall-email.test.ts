import { describe, expect, it } from "vitest";

import { recallEmail } from "@/features/recall/recall-email";
import { readUnsubscribeToken, unsubscribeToken } from "@/features/workflows/unsubscribe";

// Ticket #94: «E timpul pentru control». The cabinet first, how long since
// the last visit (never its reason or date), how to book, and the unsubscribe
// link in the footer. Nothing a person typed can break the HTML.

const base = {
  practiceName: "Cardio Plus",
  months: 6,
  practicePhone: "021 234 5678",
  unsubscribeUrl: "https://neuralmed.io/dezabonare/abc.def",
  assetBase: "https://neuralmed.io",
};

describe("recallEmail", () => {
  it("says it is time for a check-up, the cabinet first", () => {
    const m = recallEmail({ ...base, bookUrl: "https://neuralmed.io/portal/programari/noua" });
    expect(m.subject).toBe("Cardio Plus: e timpul pentru control");
    expect(m.text).toContain("Au trecut peste 6 luni de la ultima vizită dumneavoastră la Cardio Plus.");
    expect(m.html).toMatch(/<a href="https:\/\/neuralmed\.io\/portal\/programari\/noua"[^>]*>Faceți o programare/);
    expect(m.text).toContain("Vă puteți programa din portalul pacientului sau sunând la cabinet, la 021 234 5678.");
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
  });

  it("without the portal, leads to the cabinet's phone and has no button", () => {
    const m = recallEmail(base);
    expect(m.text).toContain("Sunați la cabinet, la 021 234 5678, ca să vă programați.");
    expect(m.html).not.toContain("Faceți o programare");
  });

  it("about a child, to the Aparținător; one month in the singular", () => {
    expect(recallEmail({ ...base, forChild: "Matei" }).text).toContain("ultima vizită lui Matei la Cardio Plus");
    expect(recallEmail({ ...base, months: 1 }).text).toContain("Au trecut peste o lună");
  });

  it("always carries the unsubscribe link and why it was sent", () => {
    const m = recallEmail(base);
    expect(m.text).toContain("Nu mai doriți aceste emailuri? Dezabonați-vă: https://neuralmed.io/dezabonare/abc.def");
    expect(m.html).toContain('href="https://neuralmed.io/dezabonare/abc.def"');
    expect(m.text).toContain("ați fost de acord ca Cardio Plus să vă contacteze pentru controale");
  });

  it("escapes what a person typed", () => {
    const m = recallEmail({ ...base, practiceName: "Clinica <b>X</b>", forChild: "<script>" });
    expect(m.html).not.toContain("<b>");
    expect(m.html).not.toContain("<script>");
  });
});

describe("the recall unsubscribe token (#94)", () => {
  const SECRET = "s".repeat(40);
  it("carries its cabinet and Pacient, signed", () => {
    const token = unsubscribeToken("Ana@X.ro", "recall", SECRET, "p-1:pt-1");
    expect(readUnsubscribeToken(token, SECRET)).toEqual({ email: "ana@x.ro", list: "recall", scope: "p-1:pt-1" });
    expect(readUnsubscribeToken(token, `${SECRET}x`)).toBeNull();
  });

  it("refuses a recall token without a scope, and a marketing one with a scope", () => {
    expect(readUnsubscribeToken(unsubscribeToken("a@x.ro", "recall", SECRET), SECRET)).toBeNull();
    expect(readUnsubscribeToken(unsubscribeToken("a@x.ro", "cold", SECRET, "p:q"), SECRET)).toBeNull();
  });
});
