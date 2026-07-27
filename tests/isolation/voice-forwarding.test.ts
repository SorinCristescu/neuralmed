import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  forwardingCodes,
  getVoiceForwarding,
} from "@/features/voice/server/forwarding";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  practices,
} from "@/lib/db/tier1/schema";

// TASK-075 (CI-blocking, live DB): the operational forwarding view is
// premium-gated, and the carrier codes embed the practice's voice number.

async function seed(tier: string, voiceNumber: string | null) {
  const suffix = randomUUID().slice(0, 12);
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_fw_${suffix}`,
      name: "Cabinet Forward",
      specialty: "cardiologie",
      subscriptionTier: tier,
    })
    .returning({ id: practices.id });
  if (voiceNumber) {
    await db1.insert(cabinetTelephony).values({
      practiceId: p.id,
      realPhone: "+40212000000",
      twilioNumber: voiceNumber,
      carrier: "orange",
      forwardingVerified: true,
      aiReceptionEnabled: true,
    });
  }
  return p.id;
}

describe("voice forwarding settings (TASK-075)", () => {
  it("forwardingCodes embeds the number in the standard GSM codes", () => {
    const codes = forwardingCodes("+40740123456");
    const byKey = Object.fromEntries(codes.map((c) => [c.key, c.code]));
    expect(byKey.no_answer).toBe("**61*+40740123456#");
    expect(byKey.busy).toBe("**67*+40740123456#");
    expect(byKey.unreachable).toBe("**62*+40740123456#");
    expect(byKey.cancel).toBe("##002#");
  });

  it("a non-premium practice is gated out entirely", async () => {
    const starter = await getVoiceForwarding(await seed("starter", "+40740000001"));
    expect(starter).toEqual({ premium: false });
    const professional = await getVoiceForwarding(await seed("professional", "+40740000002"));
    expect(professional).toEqual({ premium: false });
  });

  it("a premium practice sees its number and the forwarding codes", async () => {
    const res = await getVoiceForwarding(await seed("premium", "+40740000003"));
    expect(res.premium).toBe(true);
    if (res.premium) {
      expect(res.voiceNumber).toBe("+40740000003");
      expect(res.codes).toHaveLength(4);
      expect(res.codes[0].code).toContain("+40740000003");
    }
  });

  it("premium but no number assigned yet → premium with an empty code list", async () => {
    const res = await getVoiceForwarding(await seed("premium", null));
    expect(res.premium).toBe(true);
    if (res.premium) {
      expect(res.voiceNumber).toBeNull();
      expect(res.codes).toEqual([]);
    }
  });

  it("premium in read-only grace is gated out (AI off)", async () => {
    const id = await seed("premium", "+40740000004");
    await db1
      .update(practices)
      .set({ billingStatus: "grace" })
      .where(eq(practices.id, id));
    expect(await getVoiceForwarding(id)).toEqual({ premium: false });
  });
});
