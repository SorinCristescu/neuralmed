import { afterEach, describe, expect, it, vi } from "vitest";

import {
  bookingConfirmationBody,
  reminderBody,
  sendTwilioWhatsApp,
} from "@/features/reception/server/messages";

// TASK-052: outbound transport (Twilio REST via fetch) + fixed templates.

const DETAILS = {
  visitTypeName: "Consultație cardiologie",
  physicianName: "Dr. Ionescu",
  startsAt: new Date("2026-07-20T07:30:00Z"), // 10:30 Bucharest
  practiceName: "Cabinet Test",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("sendTwilioWhatsApp", () => {
  it("skips (and does not throw) without credentials", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    const result = await sendTwilioWhatsApp({
      from: "+40740000001",
      to: "+40740000002",
      body: "test",
    });
    expect(result).toEqual({ skipped: true });
  });

  it("POSTs basic-auth urlencoded params with whatsapp: prefixes", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "secret");
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ sid: "SMout1" }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendTwilioWhatsApp({
      from: "+40740000001",
      to: "+40740000002",
      body: "salut",
    });
    expect(result).toEqual({ sid: "SMout1" });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json",
    );
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from("ACtest:secret").toString("base64")}`,
    );
    const params = init.body as URLSearchParams;
    expect(params.get("From")).toBe("whatsapp:+40740000001");
    expect(params.get("To")).toBe("whatsapp:+40740000002");
    expect(params.get("Body")).toBe("salut");
  });

  it("throws with the HTTP status only (no body echo) on failure", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "secret");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("secret PHI details", { status: 400 })),
    );
    await expect(
      sendTwilioWhatsApp({ from: "+1", to: "+2", body: "x" }),
    ).rejects.toThrow(/HTTP 400/);
  });
});

describe("fixed outbound templates", () => {
  const INTAKE = "https://app.example/intake/tok123";

  it("booking confirmation names the appointment; intake link only when present (TASK-056)", () => {
    const withIntake = bookingConfirmationBody({ ...DETAILS, intakeUrl: INTAKE });
    expect(withIntake).toContain("Consultație cardiologie");
    expect(withIntake).toContain("Dr. Ionescu");
    expect(withIntake).toContain("Cabinet Test");
    expect(withIntake).toContain("10:30"); // Bucharest wall time, not UTC
    expect(withIntake).toContain("pre-consultație");
    expect(withIntake).toContain(INTAKE);

    // No published intake form → no promise of a form, no link.
    const noIntake = bookingConfirmationBody(DETAILS);
    expect(noIntake).not.toContain("pre-consultație");
    expect(noIntake).not.toContain("http");
  });

  it("T-24h nudges the intake link only while unsubmitted; T-2h never does (TASK-056)", () => {
    expect(reminderBody("t24", { ...DETAILS, intakeUrl: INTAKE })).toContain(INTAKE);
    expect(reminderBody("t24", DETAILS)).not.toContain("http"); // submitted/absent → no nudge
    // T-2h is the day-of reminder — never carries the intake link.
    expect(reminderBody("t2", { ...DETAILS, intakeUrl: INTAKE })).not.toContain(INTAKE);
  });

  it("reminder templates differ per window and stay XML-safe", () => {
    const t24 = reminderBody("t24", DETAILS);
    const t2 = reminderBody("t2", DETAILS);
    expect(t24).toContain("reamintim");
    expect(t2).toContain("astăzi");
    for (const body of [t24, t2, bookingConfirmationBody(DETAILS)]) {
      expect(body).not.toMatch(/[&<>]/);
      expect(body).toContain("10:30");
    }
  });
});
