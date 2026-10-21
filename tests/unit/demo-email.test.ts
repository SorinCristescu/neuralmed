import { describe, expect, it } from "vitest";

import { demoAccessEmail } from "@/features/demo/email";

// The demo access e-mail (approved template): personalised with the contact
// and their own message, the link on a button, the app's brand lock, and
// nothing the prospect typed can break the HTML.

const base = {
  contactName: "Dr. Andreea Popescu",
  practiceName: "Cabinet Cardio Vita",
  demoType: "link" as const,
  link: "https://neuralmed.io/demo/acces/abc.def",
  expiresAt: new Date("2026-11-04T08:00:00Z"),
  assetBase: "https://neuralmed.io",
};

describe("demoAccessEmail", () => {
  it("greets the contact by name and puts the link on a button", () => {
    const m = demoAccessEmail(base);
    expect(m.subject).toBe("Dr. Andreea Popescu, cabinetul demo NeuralMed vă așteaptă");
    expect(m.html).toContain("Bună ziua, Dr. Andreea Popescu");
    expect(m.html).toMatch(/<a href="https:\/\/neuralmed\.io\/demo\/acces\/abc\.def"[^>]*>Intră în cabinetul demo/);
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/wordmark-black@2x.png"');
    expect(m.text).toContain(base.link);
  });

  it("uses the prospect's message as the reason, only when there is one", () => {
    expect(demoAccessEmail(base).html).not.toContain("Ne-ați scris");
    const m = demoAccessEmail({ ...base, message: "  Vrem să vedem\n programările online.  " });
    expect(m.html).toContain("Ne-ați scris");
    expect(m.html).toContain("„Vrem să vedem programările online.”");
    expect(m.text).toContain("Ne-ați scris: „Vrem să vedem programările online.”");
  });

  it("escapes everything the prospect typed", () => {
    const m = demoAccessEmail({
      ...base,
      contactName: 'Ion <script>alert(1)</script>',
      practiceName: 'Cabinet "X" & <b>Y</b>',
      message: "<img src=x onerror=alert(1)>",
    });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<img src=x");
    expect(m.html).toContain("Ion &lt;script&gt;");
    expect(m.html).toContain("Cabinet &quot;X&quot; &amp; &lt;b&gt;Y&lt;/b&gt;");
  });

  it("adds the meeting note for online and onsite demos", () => {
    expect(demoAccessEmail(base).html).not.toContain("video-call");
    expect(demoAccessEmail({ ...base, demoType: "online" }).html).toContain("video-call");
    expect(demoAccessEmail({ ...base, demoType: "onsite" }).html).toContain("ziua vizitei");
  });

  it("caps a long message", () => {
    const m = demoAccessEmail({ ...base, message: "a".repeat(1000) });
    expect(m.html).toMatch(/a{277}…/);
    expect(m.html).not.toMatch(/a{300}/);
  });
});
