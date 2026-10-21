import { afterEach, describe, expect, it, vi } from "vitest";

import { isPlatformEventType, PLATFORM_EVENTS, platformEventLabel } from "@/features/workflows/events";
import { triggerEvent } from "@/features/workflows/nodes/trigger-event";

// Platform events (docs/plans/automatizari.md, step 12): the catalog the
// "Eveniment" trigger offers, what publishing it registers, and an emitter
// that never breaks the caller.

const send = vi.hoisted(() => vi.fn());
vi.mock("@/inngest/client", () => ({ inngest: { send } }));

afterEach(() => {
  send.mockReset();
  vi.unstubAllEnvs();
});

describe("platform event catalog", () => {
  it("has unique types, each tied to an entity the dispatcher can load", () => {
    const types = PLATFORM_EVENTS.map((e) => e.type);
    expect(new Set(types).size).toBe(types.length);
    for (const e of PLATFORM_EVENTS) expect(["demo", "newsletter", "cold", "cabinet"]).toContain(e.entity);
    expect(isPlatformEventType("demo.requested")).toBe(true);
    expect(isPlatformEventType("nope")).toBe(false);
    expect(platformEventLabel("demo.requested")).toBe("Cerere demo nouă");
  });
});

describe("trigger.event", () => {
  it("registers the event it listens for, with its label for the list", () => {
    expect(triggerEvent.trigger?.kind).toBe("event");
    expect(triggerEvent.trigger?.register?.({ event: "billing.payment_failed" }, new Date())).toEqual({
      config: { event: "billing.payment_failed", label: "Plată eșuată" },
    });
  });

  it("accepts only known events", () => {
    expect(triggerEvent.params.safeParse({ event: "demo.requested" }).success).toBe(true);
    expect(triggerEvent.params.safeParse({ event: "made.up" }).success).toBe(false);
  });
});

describe("emitPlatformEvent", () => {
  it("sends ids only, as platform/event", async () => {
    const { emitPlatformEvent } = await import("@/lib/platform/events");
    await emitPlatformEvent("demo.requested", { id: "r1" });
    expect(send).toHaveBeenCalledWith({ name: "platform/event", data: { id: "r1", type: "demo.requested" } });
  });

  it("never throws when the event cannot be sent", async () => {
    const { emitPlatformEvent } = await import("@/lib/platform/events");
    send.mockRejectedValue(new Error("network"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(emitPlatformEvent("newsletter.subscribed", { id: "n1" })).resolves.toBeUndefined();
    spy.mockRestore();
  });

  it("is silent in the demo deployment", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    const { emitPlatformEvent } = await import("@/lib/platform/events");
    await emitPlatformEvent("demo.requested", { id: "r1" });
    expect(send).not.toHaveBeenCalled();
  });
});
