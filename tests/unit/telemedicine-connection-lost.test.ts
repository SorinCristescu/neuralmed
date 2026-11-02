// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LOST_AFTER_MS, useConnectionLost } from "@/components/features/telemedicine/call/call-context";

// A broken connection (#253, Q-C7): the call reconnects on its own for 60 s;
// after that the incident goes in the journal as «connection_lost» and the
// doctor is asked what to do.

describe("useConnectionLost", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reports the loss once, 60 s into a reconnection", () => {
    const onIncident = vi.fn();
    const { result, rerender } = renderHook(({ r }) => useConnectionLost(r, onIncident), { initialProps: { r: false } });
    rerender({ r: true });
    act(() => vi.advanceTimersByTime(LOST_AFTER_MS - 1));
    expect(result.current.lost).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.lost).toBe(true);
    expect(onIncident).toHaveBeenCalledExactlyOnceWith("connection_lost");
  });

  it("says nothing when the connection comes back in time, and clears once it is back", () => {
    const onIncident = vi.fn();
    const { result, rerender } = renderHook(({ r }) => useConnectionLost(r, onIncident), { initialProps: { r: true } });
    act(() => vi.advanceTimersByTime(30_000));
    rerender({ r: false });
    act(() => vi.advanceTimersByTime(60_000));
    expect(result.current.lost).toBe(false);
    expect(onIncident).not.toHaveBeenCalled();
    rerender({ r: true });
    act(() => vi.advanceTimersByTime(LOST_AFTER_MS));
    expect(result.current.lost).toBe(true);
    act(() => result.current.dismiss());
    expect(result.current.lost).toBe(false);
  });
});
