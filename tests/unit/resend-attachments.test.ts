import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/tier1/client", () => ({ db1: {} }));

import { sendViaResend } from "@/features/notifications/server/email";

// The forms e-mail carries its QR code as an inline image: Resend wants the
// file base64-encoded with a content_id the HTML points at (cid:<id>).

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("sendViaResend attachments", () => {
  it("sends an inline image as base64 with its content_id", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("DEMO_MODE", "");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const ok = await sendViaResend({
      to: "a@b.ro",
      subject: "S",
      text: "T",
      html: '<img src="cid:formulare-qr">',
      attachments: [{ filename: "formulare-qr.png", content: Buffer.from("png-bytes"), contentId: "formulare-qr" }],
    });
    expect(ok).toBe(true);
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.attachments).toEqual([
      { filename: "formulare-qr.png", content: Buffer.from("png-bytes").toString("base64"), content_id: "formulare-qr" },
    ]);
  });

  it("sends no attachments field when there are none", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("DEMO_MODE", "");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await sendViaResend({ to: "a@b.ro", subject: "S", text: "T" });
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body).not.toHaveProperty("attachments");
  });
});
