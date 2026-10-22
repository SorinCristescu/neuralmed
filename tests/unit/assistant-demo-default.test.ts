import { afterEach, describe, expect, it, vi } from "vitest";

// In the demo, a doctor who never saved assistant settings starts with the
// first female voice of the catalog; the main app keeps no voice preselected.

vi.mock("@/lib/db/tier1/client", () => {
  const chain = { select: () => chain, from: () => chain, where: () => chain, limit: async () => [] };
  return { db1: chain };
});
vi.mock("@/features/assistant/server/voiceStore", () => ({
  listVoices: async () => [
    { id: "1", voiceId: "male-1", name: "Daniel", gender: "male", description: "" },
    { id: "2", voiceId: "female-1", name: "Antonia", gender: "female", description: "" },
    { id: "3", voiceId: "female-2", name: "Corina", gender: "female", description: "" },
  ],
}));

const { getAssistantConfig, DEFAULT_CONFIG } = await import("@/features/assistant/server/config");

afterEach(() => {
  delete process.env.DEMO_MODE;
});

describe("assistant default config", () => {
  it("preselects the first female voice in the demo", async () => {
    process.env.DEMO_MODE = "1";
    const config = await getAssistantConfig("member");
    expect(config.voiceId).toBe("female-1");
    expect(config.assistantName).toBe(DEFAULT_CONFIG.assistantName);
  });

  it("keeps no voice preselected in the main app", async () => {
    const config = await getAssistantConfig("member");
    expect(config).toEqual(DEFAULT_CONFIG);
  });
});
