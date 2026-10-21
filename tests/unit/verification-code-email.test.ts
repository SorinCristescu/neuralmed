import { beforeEach, describe, expect, it, vi } from "vitest";

import { verificationCodeEmail } from "@/lib/email/verification-code";

// The sign-in code e-mail: Romanian, on the NeuralMed frame, delivered by us
// from Clerk's email.created webhook (no "[Development]" prefix).

describe("verificationCodeEmail", () => {
  it("puts the code in the subject and in the body, in Romanian", () => {
    const m = verificationCodeEmail({ code: "482913", assetBase: "https://neuralmed.io" });
    expect(m.subject).toBe("482913 este codul dumneavoastră NeuralMed");
    expect(m.subject).not.toMatch(/development/i);
    expect(m.html).toContain(">482913</td>");
    expect(m.html).toContain("Codul dumneavoastră de verificare");
    expect(m.html).toContain("Valabil 10 minute");
    expect(m.html).toContain('src="https://neuralmed.io/assets/email/mark@2x.png"');
    expect(m.text).toContain("482913");
  });

  it("shows where the request came from only when known, escaped", () => {
    expect(verificationCodeEmail({ code: "1" }).html).not.toContain("Cererea a venit de pe");
    const m = verificationCodeEmail({ code: "1", requestedFrom: "Chrome <b>x</b>" });
    expect(m.html).toContain("Chrome &lt;b&gt;x&lt;/b&gt;");
  });
});

const send = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/features/notifications/server/email", () => ({ sendViaResend: send }));
vi.mock("@/features/onboarding/server/sync", () => ({ removeMember: vi.fn(), upsertMember: vi.fn(), upsertPractice: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({ clerkClient: vi.fn() }));
const verified = vi.hoisted(() => ({ event: null as unknown }));
vi.mock("svix", () => ({
  Webhook: class {
    verify() {
      return verified.event;
    }
  },
}));

const { POST } = await import("@/app/api/webhooks/clerk/route");
const call = (event: unknown) => {
  verified.event = event;
  return POST(new Request("https://app.test/api/webhooks/clerk", { method: "POST", body: "{}" }));
};

describe("Clerk webhook: email.created", () => {
  beforeEach(() => {
    send.mockClear();
    vi.stubEnv("CLERK_WEBHOOK_SECRET", "whsec_test");
  });

  it("delivers a verification code Clerk left to us", async () => {
    const res = await call({
      type: "email.created",
      data: { slug: "verification_code", delivered_by_clerk: false, to_email_address: "a@x.ro", data: { otp_code: "123456" } },
    });
    expect(res.status).toBe(200);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: "a@x.ro", subject: "123456 este codul dumneavoastră NeuralMed" }));
  });

  it("delivers the other Clerk e-mails left to us, in Romanian", async () => {
    const res = await call({
      type: "email.created",
      data: {
        slug: "organization_invitation",
        delivered_by_clerk: false,
        to_email_address: "b@x.ro",
        data: { action_url: "https://x.test/accept", org: { name: "Cardio Plus" } },
      },
    });
    expect(res.status).toBe(200);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: "b@x.ro", subject: "Cardio Plus vă invită în echipă pe NeuralMed" }));
  });

  it("leaves alone what Clerk still delivers itself, and what it cannot render", async () => {
    await call({ type: "email.created", data: { slug: "verification_code", delivered_by_clerk: true, to_email_address: "a@x.ro" } });
    await call({ type: "email.created", data: { slug: "billing_receipt", delivered_by_clerk: false, to_email_address: "a@x.ro" } });
    const res = await call({ type: "email.created", data: { slug: "invitation", delivered_by_clerk: false, to_email_address: "a@x.ro" } });
    expect(res.status).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });

  it("answers 500 so Svix retries when the send fails", async () => {
    send.mockResolvedValueOnce(false);
    const res = await call({
      type: "email.created",
      data: { slug: "verification_code", delivered_by_clerk: false, to_email_address: "a@x.ro", subject: "654321 is your verification code" },
    });
    expect(res.status).toBe(500);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ subject: "654321 este codul dumneavoastră NeuralMed" }));
  });
});
