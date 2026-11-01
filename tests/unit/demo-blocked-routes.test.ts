import { describe, expect, it } from "vitest";
import { createRouteMatcher } from "@clerk/nextjs/server";
import { NextRequest } from "next/server";
import { DEMO_BLOCKED_API, DEMO_REDIRECT_TO_MAIN, mainSiteUrl } from "@/lib/demo/blockedRoutes";

const blocked = createRouteMatcher(DEMO_BLOCKED_API);
const req = (path: string) => new NextRequest(new URL(path, "https://demo.neuralmed.io"));

describe("demo deployment API blocklist", () => {
  it("lets the inbound voice call and the relay turn through", () => {
    expect(blocked(req("/api/webhooks/twilio/voice"))).toBe(false);
    expect(blocked(req("/api/voice/turn"))).toBe(false);
  });

  it("keeps message status and real-account webhooks off", () => {
    for (const path of [
      "/api/webhooks/twilio/status",
      "/api/webhooks/clerk",
      "/api/webhooks/stripe",
      "/api/agent/pair",
      // Suport (#228): the demo sends sesizări TO production; it serves no relay.
      "/api/support/relay",
    ]) {
      expect(blocked(req(path)), path).toBe(true);
    }
  });
});

describe("demo deployment pages that open on the real site", () => {
  const toMain = createRouteMatcher(DEMO_REDIRECT_TO_MAIN);

  it("sends the contact page (demo request, newsletter) to the real site", () => {
    expect(toMain(req("/contact"))).toBe(true);
    expect(toMain(req("/contact?tip=demo"))).toBe(true);
  });

  it("leaves the app and the other public pages alone", () => {
    for (const path of ["/", "/dashboard", "/pricing", "/documentatie", "/demo/acces/x"]) {
      expect(toMain(req(path)), path).toBe(false);
    }
  });

  it("points at neuralmed.io unless configured", () => {
    expect(mainSiteUrl({})).toBe("https://neuralmed.io");
    expect(mainSiteUrl({ MAIN_SITE_URL: "https://staging.neuralmed.io/" })).toBe("https://staging.neuralmed.io");
  });
});
