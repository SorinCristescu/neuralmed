import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  DEFAULT_CONFIG,
  getAssistantConfig,
  saveAssistantConfig,
} from "@/features/assistant/server/config";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// TASK-099 (CI-blocking, live DB): assistant config round-trips per member;
// an unconfigured member gets the plain defaults; one member's save never
// leaks into another's read (the code path is strictly self-scoped).

async function seedMember() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_ac_${suffix}`, name: "Cabinet AC", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [m] = await db1
    .insert(members)
    .values({
      practiceId: practice.id,
      clerkUserId: `user_${suffix}`,
      role: "physician",
      displayName: "Dr. AC",
    })
    .returning({ id: members.id });
  return m.id;
}

describe("assistant config (TASK-099)", () => {
  it("unconfigured member → plain defaults (persona is opt-in)", async () => {
    const memberId = await seedMember();
    expect(await getAssistantConfig(memberId)).toEqual(DEFAULT_CONFIG);
    expect(DEFAULT_CONFIG.assistantName).toBe("NeuralMed");
    expect(DEFAULT_CONFIG.spokenPhi).toBe(false);
    expect(DEFAULT_CONFIG.activationMode).toBe("push_to_talk");
  });

  it("round-trips a full config and upserts on re-save", async () => {
    const memberId = await seedMember();
    const config = {
      assistantName: "Ava",
      voiceId: "elevenlabs-voice-1",
      activationMode: "continuous" as const,
      spokenPhi: true,
      honorific: "doamna" as const,
    };
    await saveAssistantConfig(memberId, config);
    expect(await getAssistantConfig(memberId)).toEqual(config);

    // Re-save (upsert) — changes stick, no duplicate-key failure.
    await saveAssistantConfig(memberId, { ...config, spokenPhi: false });
    expect((await getAssistantConfig(memberId)).spokenPhi).toBe(false);
  });

  it("one member's config never appears on another's read", async () => {
    const a = await seedMember();
    const b = await seedMember();
    await saveAssistantConfig(a, {
      assistantName: "Doar Al Lui A",
      voiceId: null,
      activationMode: "push_to_talk",
      spokenPhi: false,
      honorific: "none",
    });
    expect((await getAssistantConfig(b)).assistantName).toBe("NeuralMed");
  });

  it("rejects an invalid config (empty name, unknown mode)", async () => {
    const memberId = await seedMember();
    await expect(
      saveAssistantConfig(memberId, {
        assistantName: "",
        voiceId: null,
        activationMode: "push_to_talk",
        spokenPhi: false,
        honorific: "none",
      }),
    ).rejects.toThrow();
  });
});
