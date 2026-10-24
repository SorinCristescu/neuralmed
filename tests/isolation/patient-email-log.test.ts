import { randomUUID } from "node:crypto";

import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { listPatientEmailLog, listPatientEmailPractices } from "@/features/notifications/server/patient-email-log";
import { createPatientEmailSender } from "@/features/notifications/server/patient-email";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Ticket #68: every e-mail to a Pacient goes through one sender, which writes
// a row in the jurnalul emailurilor. These tests drive the sender with a fake
// Resend endpoint and read the log the way Platformă does.

const created: string[] = [];
let practiceId = "";

async function newPractice(name: string): Promise<string> {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_mail_${randomUUID().slice(0, 12)}`, name, specialty: "cardiologie" })
    .returning({ id: practices.id });
  created.push(p.id);
  return p.id;
}

type Call = { url: string; body: Record<string, unknown> };
function fakeResend(response: () => Response) {
  const calls: Call[] = [];
  const post = async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return response();
  };
  return { calls, post };
}

const message = (to: string) => ({
  kind: "form_invitation" as const,
  practiceId,
  to,
  subject: "Formulare de completat",
  text: "Linkul: https://example.org/f/x",
});

beforeAll(async () => {
  practiceId = await newPractice(`Cabinet Jurnal ${randomUUID().slice(0, 6)}`);
});

afterAll(async () => {
  if (created.length) await db1.delete(practices).where(inArray(practices.id, created));
});

describe("the patient e-mail sender", () => {
  it("a send Resend accepts is logged as sent, with the Resend id, from „Cabinet X (prin NeuralMed)”", async () => {
    const resend = fakeResend(() => Response.json({ id: "re_ok_1" }));
    const send = createPatientEmailSender({ post: resend.post, apiKey: () => "re_test_key" });

    expect(await send(message("ioana.popescu@gmail.com"))).toBe(true);

    expect(resend.calls).toHaveLength(1);
    const [practice] = await db1
      .select({ name: practices.name })
      .from(practices)
      .where(inArray(practices.id, [practiceId]));
    expect(resend.calls[0].body.from).toBe(`"${practice.name} (prin NeuralMed)" <programari@neuralmed.io>`);

    const rows = await listPatientEmailLog({ practiceId });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "form_invitation",
      practiceId,
      practiceName: practice.name,
      outcome: "sent",
      resendId: "re_ok_1",
      error: null,
    });
    expect(rows[0].createdAt).toBeInstanceOf(Date);
  });

  it("a send Resend refuses is logged as failed, with the HTTP status", async () => {
    const resend = fakeResend(() => Response.json({ message: "invalid" }, { status: 422 }));
    const send = createPatientEmailSender({ post: resend.post, apiKey: () => "re_test_key" });

    expect(await send({ ...message("refuzat@gmail.com"), kind: "form_reminder" })).toBe(false);

    const rows = await listPatientEmailLog({ practiceId, outcome: "failed" });
    expect(rows.find((r) => r.kind === "form_reminder")).toMatchObject({
      outcome: "failed",
      error: "http_422",
      resendId: null,
    });
  });

  it("without a Resend key nothing is posted, and the log says failed, not silence", async () => {
    const resend = fakeResend(() => Response.json({ id: "never" }));
    const send = createPatientEmailSender({ post: resend.post, apiKey: () => undefined });

    expect(await send({ ...message("fara.cheie@gmail.com"), kind: "appointment_reminder" })).toBe(false);

    expect(resend.calls).toHaveLength(0);
    const rows = await listPatientEmailLog({ practiceId, outcome: "failed" });
    expect(rows.find((r) => r.kind === "appointment_reminder")).toMatchObject({ outcome: "failed", error: "no_key" });
  });

  it("Resend not answering is a failed row too", async () => {
    const send = createPatientEmailSender({
      post: async () => {
        throw new Error("ECONNRESET");
      },
      apiKey: () => "re_test_key",
    });
    expect(await send(message("fara.raspuns@gmail.com"))).toBe(false);
    const rows = await listPatientEmailLog({ practiceId, outcome: "failed" });
    expect(rows.some((r) => r.error === "network")).toBe(true);
  });

  it("Resend answering too late is a failed row, and the send returns at once", async () => {
    let aborted = false;
    const send = createPatientEmailSender({
      post: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            aborted = true;
            reject(init.signal?.reason);
          });
        }),
      apiKey: () => "re_test_key",
      timeoutMs: 50,
    });

    expect(await send({ ...message("prea.tarziu@gmail.com"), kind: "appointment_confirmation" })).toBe(false);

    expect(aborted).toBe(true);
    const rows = await listPatientEmailLog({ practiceId, outcome: "failed" });
    expect(rows.find((r) => r.kind === "appointment_confirmation")).toMatchObject({
      outcome: "failed",
      error: "network",
      resendId: null,
    });
  });

  it("the recipient is never in the log in clear", async () => {
    const send = createPatientEmailSender({
      post: fakeResend(() => Response.json({ id: "re_mask" })).post,
      apiKey: () => "re_test_key",
    });
    await send(message("andreea.ionescu@yahoo.com"));
    const row = (await listPatientEmailLog({ practiceId })).find((r) => r.resendId === "re_mask");
    expect(row?.recipientMasked).toBe("an***@y***.com");
    expect(JSON.stringify(await listPatientEmailLog())).not.toContain("andreea.ionescu");
  });

  it("on the demo a seed address is skipped and logged; a real one goes out marked [Demo]", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    try {
      const resend = fakeResend(() => Response.json({ id: "re_demo" }));
      const send = createPatientEmailSender({ post: resend.post, apiKey: () => "re_test_key" });

      expect(await send(message("pacient@example.com"))).toBe(false);
      expect(resend.calls).toHaveLength(0);
      const skipped = await listPatientEmailLog({ practiceId, outcome: "skipped" });
      expect(skipped[0]).toMatchObject({ error: "demo_address", recipientMasked: "pa***@e***.com" });

      expect(await send(message("prospect@gmail.com"))).toBe(true);
      expect(resend.calls[0].body.subject).toBe("[Demo] Formulare de completat");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("Platformă › Emailuri", () => {
  it("filters by Cabinet and by result", async () => {
    const other = await newPractice(`Cabinet Altul ${randomUUID().slice(0, 6)}`);
    const ok = fakeResend(() => Response.json({ id: "re_other" }));
    await createPatientEmailSender({ post: ok.post, apiKey: () => "re_test_key" })({
      ...message("altcineva@gmail.com"),
      practiceId: other,
    });

    const mine = await listPatientEmailLog({ practiceId });
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((r) => r.practiceId === practiceId)).toBe(true);

    const theirs = await listPatientEmailLog({ practiceId: other });
    expect(theirs.map((r) => r.resendId)).toEqual(["re_other"]);

    expect((await listPatientEmailLog({ practiceId: other, outcome: "failed" }))).toEqual([]);
    const failed = await listPatientEmailLog({ practiceId, outcome: "failed" });
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.every((r) => r.outcome === "failed")).toBe(true);

    const cabinets = await listPatientEmailPractices();
    expect(cabinets.map((c) => c.id)).toEqual(expect.arrayContaining([practiceId, other]));
  });
});
