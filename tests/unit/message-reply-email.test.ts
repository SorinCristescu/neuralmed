import { describe, expect, it } from "vitest";

import { cleanMessage, previewOf } from "@/features/messages/messages";
import { messageReplyEmail } from "@/features/messages/reply-email";

// Ticket #90: the Recepție answered a Mesaj. The e-mail names the cabinet,
// leads into the thread in the portal on one button, says how to sign in and
// that a reply to it is not read. It never carries the answer itself, and
// nothing a person typed can break the HTML.

const url = "https://neuralmed.io/portal/mesaje/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222";
const base = { practiceName: "Cardio Plus", threadUrl: url, assetBase: "https://neuralmed.io" };

describe("messageReplyEmail", () => {
  it("names the cabinet first and says the Recepție answered", () => {
    const m = messageReplyEmail(base);
    expect(m.subject).toBe("Cardio Plus: Recepția v-a răspuns la mesaj");
    expect(m.html).toContain("Recepția v-a răspuns");
    expect(m.html).toContain(">Cardio Plus</strong>");
    expect(m.text).toContain("Recepția de la Cardio Plus v-a răspuns la mesaj. Răspunsul este în portalul pacientului.");
  });

  it("names the child when it goes to the Aparținător", () => {
    const m = messageReplyEmail({ ...base, forChild: "Matei" });
    expect(m.text).toContain("v-a răspuns la mesajul despre Matei.");
    expect(m.html).toContain("despre <strong");
  });

  it("puts the thread on the button, with absolute brand images, and says how to sign in", () => {
    const m = messageReplyEmail(base);
    expect(m.html).toMatch(new RegExp(`<a href="${url.replace(/[.]/g, "\\.")}"[^>]*>Citiți răspunsul`));
    expect(m.text).toContain(url);
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/wordmark-black@2x.png"');
    expect(m.html).toContain("Nu aveți nevoie de parolă");
    expect(m.text).toContain("Un răspuns la acest email nu este citit.");
  });

  it("escapes what a person typed", () => {
    const m = messageReplyEmail({ ...base, practiceName: 'Clinica <b>"X"</b>', forChild: "<script>" });
    expect(m.html).not.toContain("<b>");
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("Clinica &lt;b&gt;");
  });
});

describe("a Mesaj's text", () => {
  it("is trimmed and kept within 1–2000 characters", () => {
    expect(cleanMessage("  Bună ziua  ")).toBe("Bună ziua");
    expect(cleanMessage("   ")).toBeNull();
    expect(cleanMessage("x".repeat(2001))).toBeNull();
    expect(cleanMessage(42)).toBeNull();
  });

  it("shows one's own last Mesaj as «Dumneavoastră: …» in a list", () => {
    expect(previewOf({ author: "patient", body: "Pot\nveni?" }, "patient")).toBe("Dumneavoastră: Pot veni?");
    expect(previewOf({ author: "practice", body: "Da." }, "patient")).toBe("Da.");
    expect(previewOf(null, "patient")).toBeNull();
  });
});
