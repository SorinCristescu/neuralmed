// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { registerCallAudio, takeCallAudio, type CallMixer } from "@/lib/capture/call-audio";

// The call's sound for the scribe (#255): the capture screen takes the mix
// only while a call panel has registered one, and never after it went away.

describe("call audio registry", () => {
  it("hands out the registered call's mix, and nothing once the call is gone", () => {
    expect(takeCallAudio()).toBeNull();
    const stream = {} as MediaStream;
    const release = vi.fn();
    const mixer: CallMixer = { setStreams: vi.fn(), take: vi.fn(() => ({ stream, release })), dispose: vi.fn() };
    const off = registerCallAudio(mixer);
    expect(takeCallAudio()).toEqual({ stream, release });
    off();
    expect(takeCallAudio()).toBeNull();
  });

  it("a stale unregister does not remove a newer call's mixer", () => {
    const a: CallMixer = { setStreams: vi.fn(), take: vi.fn(() => ({ stream: {} as MediaStream, release: vi.fn() })), dispose: vi.fn() };
    const b: CallMixer = { ...a, take: vi.fn(() => ({ stream: {} as MediaStream, release: vi.fn() })) };
    const offA = registerCallAudio(a);
    const offB = registerCallAudio(b);
    offA();
    takeCallAudio();
    expect(b.take).toHaveBeenCalledOnce();
    offB();
  });
});
