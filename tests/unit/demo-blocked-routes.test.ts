import { describe, expect, it } from "vitest";
import { createRouteMatcher } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";
import { DEMO_BLOCKED_API } from "@/lib/demo/blockedRoutes";

const blocked = createRouteMatcher(DEMO_BLOCKED_API);
const req = (path: string) => new NextRequest(new URL(path, "https://demo.neuralmed.io"));

describe("demo deployment API blocklist", () => {
  it("lets the inbound voice call and the relay turn through", () => {
    expect(blocked(req("/api/webhooks/twilio/voice"))).toBe(false);
    expect(blocked(req("/api/voice/turn"))).toBe(false);
  });

  it("keeps WhatsApp, message status and real-account webhooks off", () => {
    for (const path of [
      "/api/webhooks/twilio/whatsapp",
      "/api/webhooks/twilio/status",
      "/api/webhooks/clerk",
      "/api/webhooks/stripe",
      "/api/agent/pair",
    ]) {
      expect(blocked(req(path)), path).toBe(true);
    }
  });
});
