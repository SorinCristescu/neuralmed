import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { db1 } from "@/lib/db/tier1/client";
import { demoMailbox, practices } from "@/lib/db/tier1/schema";

// The demo's simulated inbox (#95, 0150): the one patient sender keeps every
// e-mail to a Pacient there on the demo — sent to a real address or held back
// for a fictional one — and never writes it anywhere else.

const { createPatientEmailSender } = await import("@/features/notifications/server/patient-email");
const { listDemoMail } = await import("@/lib/demo/mailbox");

function fakeResend() {
  const to: string[] = [];
  const post = async (_url: string, init: RequestInit) => {
    to.push(...(JSON.parse(String(init.body)) as { to: string[] }).to);
    return Response.json({ id: `re_${to.length}` });
  };
  return { to, post };
}

async function cabinet() {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_demo_inbox_${randomUUID().slice(0, 12)}`, name: "Cabinet Demo Inbox", specialty: "cardiologie" })
    .returning({ id: practices.id });
  return p.id;
}

const mail = (practiceId: string, to: string) => ({
  kind: "appointment_moved" as const,
  practiceId,
  to,
  subject: "Programarea a fost mutată",
  text: "Programarea dumneavoastră a fost mutată.",
  html: "<p>Programarea dumneavoastră a fost <b>mutată</b>.</p>",
});

const before = process.env.DEMO_MODE;
afterEach(() => {
  process.env.DEMO_MODE = before;
});

describe("the demo inbox", () => {
  it("keeps every e-mail to a Pacient on the demo, sent or held back", async () => {
    process.env.DEMO_MODE = "1";
    const practiceId = await cabinet();
    const resend = fakeResend();
    const send = createPatientEmailSender({ post: resend.post, apiKey: () => "re_test" });

    expect(await send(mail(practiceId, "vlad.munteanu@example.com"))).toBe(false); // fictional: held back
    expect(await send(mail(practiceId, "prospect.real@gmail.com"))).toBe(true);
    expect(resend.to).toEqual(["prospect.real@gmail.com"]);

    const inbox = await listDemoMail(practiceId);
    expect(inbox.map((m) => [m.recipient, m.outcome])).toEqual([
      ["prospect.real@gmail.com", "sent"],
      ["vlad.munteanu@example.com", "skipped"],
    ]);
    expect(inbox[0].subject).toBe("[Demo] Programarea a fost mutată");
    expect(inbox[0].html).toContain("<b>mutată</b>");
    expect(inbox[0].text).toContain("a fost mutată");
  });

  it("shows a cabinet only its own e-mails", async () => {
    process.env.DEMO_MODE = "1";
    const [a, b] = [await cabinet(), await cabinet()];
    const send = createPatientEmailSender({ post: fakeResend().post, apiKey: () => "re_test" });
    await send(mail(a, "ana@example.com"));
    expect(await listDemoMail(b)).toEqual([]);
    expect(await listDemoMail(a)).toHaveLength(1);
  });

  it("writes nothing off the demo", async () => {
    process.env.DEMO_MODE = "0";
    const practiceId = await cabinet();
    const send = createPatientEmailSender({ post: fakeResend().post, apiKey: () => "re_test" });
    expect(await send(mail(practiceId, "prospect.real@gmail.com"))).toBe(true);
    const rows = await db1.select({ id: demoMailbox.id }).from(demoMailbox).where(eq(demoMailbox.practiceId, practiceId));
    expect(rows).toEqual([]);
  });
});
