import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { cabinetTelephony, members, practices } from "@/lib/db/tier1/schema";

// #54: the message a physician confirms in the assistant leaves from the
// cabinet's WhatsApp sender, never from its voice number (Twilio rejects
// that with 63007). A cabinet without WhatsApp gets a clear error instead.

const state: { ctx: PracticeContext | null } = { ctx: null };
const sent: { fromNumber: string; patientPhone: string }[] = [];

vi.mock("@/lib/auth/context", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/context")>()),
  getPracticeContext: vi.fn(async () => state.ctx),
}));
// The outbound edge only: record what would leave, send nothing.
vi.mock("@/features/reception/server/messages", async (orig) => ({
  ...(await orig<typeof import("@/features/reception/server/messages")>()),
  sendPracticeWhatsApp: vi.fn(async (input: { fromNumber: string; patientPhone: string }) => {
    sent.push({ fromNumber: input.fromNumber, patientPhone: input.patientPhone });
    return true;
  }),
}));

const { commitProposal } = await import("@/features/assistant/server/confirmActions");

const digits = () => String(Math.floor(Math.random() * 1e8)).padStart(8, "0");

async function seedCabinet(telephony: { whatsappSenderId: string | null }) {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_afs_${suffix}`, name: "Cabinet AFS", specialty: "cardiologie", whatsappEnabled: true })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: practice.id, clerkUserId: `user_afs_${suffix}`, role: "physician", displayName: "Dr. AFS" })
    .returning({ id: members.id });
  const voiceNumber = `+4031${digits()}`;
  await db1.insert(cabinetTelephony).values({
    practiceId: practice.id,
    twilioNumber: voiceNumber,
    whatsappSenderId: telephony.whatsappSenderId,
    aiReceptionEnabled: true,
  });
  state.ctx = { practiceId: practice.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" };
  return { voiceNumber };
}

const proposal = (patientPhone: string) => ({
  kind: "followup_message" as const,
  patientPhone,
  body: "Vă rog să reveniți pentru control luna viitoare.",
});

describe("assistant follow-up message sender (#54)", () => {
  beforeEach(() => {
    sent.length = 0;
  });

  it("leaves from the cabinet's WhatsApp sender, not its voice number", async () => {
    const sender = `+4037${digits()}`;
    const { voiceNumber } = await seedCabinet({ whatsappSenderId: sender });
    const patientPhone = `+407${digits()}`;

    const result = await commitProposal({ proposal: proposal(patientPhone) });

    expect(result).toEqual({ ok: true });
    expect(sent).toEqual([{ fromNumber: sender, patientPhone }]);
    expect(sent[0].fromNumber).not.toBe(voiceNumber);
  });

  it("a cabinet without WhatsApp gets a clear error and nothing is sent", async () => {
    await seedCabinet({ whatsappSenderId: null });

    const result = await commitProposal({ proposal: proposal(`+407${digits()}`) });

    expect(result).toEqual({
      ok: false,
      error: "Cabinetul nu are WhatsApp activ; mesajul nu poate fi trimis.",
    });
    expect(sent).toHaveLength(0);
  });
});
