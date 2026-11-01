import { afterEach, describe, expect, it, vi } from "vitest";

import { emailReplyToSender, notifyTeamOfSupport } from "@/features/support/server/notify";

// Suport notifications (#227): the team hears of every new sesizare and every
// new cabinet message (push, and e-mail when SUPPORT_ALERT_EMAIL is set); the
// sender gets the team's reply by e-mail, linked to the right app.

const ID = "0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f";
const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

describe("notifyTeamOfSupport", () => {
  it("pushes to the staff, and e-mails the alert address only when it is set", async () => {
    process.env.APP_URL = "https://app.neuralmed.io";
    delete process.env.SUPPORT_ALERT_EMAIL;
    const push = vi.fn(async () => ({ sent: 1 }));
    const email = vi.fn(async () => true);
    const t = { id: ID, number: 3, kind: "new" as const, category: "bug" as const, origin: "Cabinet X", demo: false };
    await notifyTeamOfSupport(t, { push, email });
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ title: "Suport", url: `/platform/support/${ID}` }));
    expect(email).not.toHaveBeenCalled();

    process.env.SUPPORT_ALERT_EMAIL = "suport@neuralmed.io";
    await notifyTeamOfSupport(t, { push, email });
    expect(email).toHaveBeenCalledWith(expect.objectContaining({ to: "suport@neuralmed.io", subject: expect.stringContaining("S-0003") }));
  });
});

describe("emailReplyToSender", () => {
  const reply = { id: ID, number: 42, source: "cabinet" as const, senderName: "Ana", senderEmail: "ana@example.com", practiceEmail: "cab@example.com", reply: "Rezolvat." };

  it("sends the reply to the sender, linked to the main app", async () => {
    process.env.APP_URL = "https://app.neuralmed.io";
    const email = vi.fn(async () => true);
    expect(await emailReplyToSender(reply, email)).toBe(true);
    expect(email).toHaveBeenCalledWith(
      expect.objectContaining({ to: "ana@example.com", subject: "Răspuns la sesizarea S-0042", text: expect.stringContaining(`https://app.neuralmed.io/support/${ID}`) }),
    );
  });

  it("falls back to the cabinet's address, and links a demo visitor to the demo", async () => {
    process.env.NEXT_PUBLIC_DEMO_APP_URL = "https://demo.neuralmed.io";
    const email = vi.fn(async () => true);
    await emailReplyToSender({ ...reply, senderEmail: null }, email);
    expect(email).toHaveBeenLastCalledWith(expect.objectContaining({ to: "cab@example.com" }));
    await emailReplyToSender({ ...reply, source: "demo" }, email);
    expect(email).toHaveBeenLastCalledWith(expect.objectContaining({ text: expect.stringContaining(`https://demo.neuralmed.io/support/${ID}`) }));
  });

  it("sends nothing when there is no address", async () => {
    const email = vi.fn(async () => true);
    expect(await emailReplyToSender({ ...reply, senderEmail: null, practiceEmail: null }, email)).toBe(false);
    expect(email).not.toHaveBeenCalled();
  });
});
