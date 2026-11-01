import { describe, expect, it } from "vitest";

import { supportAlertEmail, supportReplyEmail } from "@/features/support/email";

// Suport e-mails (#227): the team's reply reaches the sender with its text
// and the sesizare's number; the team hears of new sesizări. Nothing a person
// typed can break the HTML, and the cabinet's own description never travels.

const reply = {
  number: 42,
  senderName: "Ana Ionescu",
  reply: "Am corectat eroarea.\nVă rugăm să reîncărcați pagina.",
  link: "https://app.neuralmed.io/support/0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f",
  assetBase: "https://neuralmed.io",
};

describe("supportReplyEmail", () => {
  it("names the sesizare's number in the subject and the body", () => {
    const m = supportReplyEmail(reply);
    expect(m.subject).toBe("Răspuns la sesizarea S-0042");
    expect(m.html).toContain("Sesizarea S-0042");
    expect(m.text).toContain("S-0042");
  });

  it("carries the team's reply, line breaks kept, and greets the sender", () => {
    const m = supportReplyEmail(reply);
    expect(m.html).toContain("Bună ziua, Ana Ionescu");
    expect(m.html).toContain("Am corectat eroarea.<br>Vă rugăm să reîncărcați pagina.");
    expect(m.text).toContain("Am corectat eroarea.\nVă rugăm să reîncărcați pagina.");
  });

  it("links to the sesizare on a button, with the brand images on absolute URLs", () => {
    const m = supportReplyEmail(reply);
    expect(m.html).toMatch(/<a href="https:\/\/app\.neuralmed\.io\/support\/0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f"[^>]*>Deschide sesizarea/);
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
    expect(m.text).toContain(reply.link);
  });

  it("escapes what people typed", () => {
    const m = supportReplyEmail({ ...reply, senderName: "Ion <b>x</b>", reply: 'Vezi <script>alert("1")</script>' });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<b>x</b>");
    expect(m.html).toContain("&lt;script&gt;");
  });
});

describe("supportAlertEmail", () => {
  const alert = {
    number: 7,
    kind: "new" as const,
    category: "feature" as const,
    origin: "Cabinet Exemplu",
    demo: false,
    link: "https://app.neuralmed.io/platform/support/0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f",
    assetBase: "https://neuralmed.io",
  };

  it("says what arrived, from where, with a link to the platform", () => {
    const m = supportAlertEmail(alert);
    expect(m.subject).toBe("Sesizare nouă S-0007 · Funcționalitate nouă · Cabinet Exemplu");
    expect(m.html).toMatch(/<a href="https:\/\/app\.neuralmed\.io\/platform\/support\/[^"]+"[^>]*>Deschide în Platformă/);
    expect(m.text).toContain(alert.link);
  });

  it("marks the demo, and a cabinet's new message", () => {
    expect(supportAlertEmail({ ...alert, demo: true }).subject).toContain("Demo · Cabinet Exemplu");
    expect(supportAlertEmail({ ...alert, kind: "message" }).subject).toBe("Mesaj nou la sesizarea S-0007 · Funcționalitate nouă · Cabinet Exemplu");
  });

  it("escapes the origin", () => {
    expect(supportAlertEmail({ ...alert, origin: "<i>Cab</i>" }).html).not.toContain("<i>Cab</i>");
  });
});
