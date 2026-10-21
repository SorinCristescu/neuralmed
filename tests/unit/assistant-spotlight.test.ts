// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { popoverPosition, waitForTarget } from "@/features/assistant/navigation/spotlight";

// The guided tour's mechanics: a step waits for its data-doc target (a screen
// still loading), gives up after the timeout so the step falls back to text,
// and places its popover inside the viewport.

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("waitForTarget", () => {
  it("finds a target already on the page", async () => {
    document.body.innerHTML = `<button data-doc="buton-confirma">Confirmă</button>`;
    expect((await waitForTarget("buton-confirma"))?.textContent).toBe("Confirmă");
  });

  it("waits for a target that appears later", async () => {
    const found = waitForTarget("dialog-programare", 2000);
    setTimeout(() => {
      document.body.insertAdjacentHTML("beforeend", `<div data-doc="dialog-programare">D</div>`);
    }, 10);
    expect((await found)?.textContent).toBe("D");
  });

  it("gives up after the timeout", async () => {
    vi.useFakeTimers();
    const found = waitForTarget("nu-exista", 5000);
    vi.advanceTimersByTime(5000);
    expect(await found).toBeNull();
  });

  it("treats the target as data, not as a selector", async () => {
    document.body.innerHTML = `<button data-doc="a">A</button>`;
    vi.useFakeTimers();
    const found = waitForTarget(`a"],body,[x="`, 10);
    vi.advanceTimersByTime(10);
    expect(await found).toBeNull();
  });
});

describe("popoverPosition", () => {
  const viewport = { width: 1200, height: 800 };
  const popover = { width: 320, height: 160 };

  it("goes under the target when it fits", () => {
    expect(popoverPosition({ top: 100, left: 200, width: 80, height: 30 }, popover, viewport)).toEqual({ top: 142, left: 200 });
  });

  it("goes above a target near the bottom", () => {
    expect(popoverPosition({ top: 700, left: 200, width: 80, height: 30 }, popover, viewport)).toEqual({ top: 528, left: 200 });
  });

  it("stays inside the viewport at the right edge", () => {
    expect(popoverPosition({ top: 100, left: 1150, width: 40, height: 30 }, popover, viewport).left).toBe(864);
  });

  it("centres when there is no target", () => {
    expect(popoverPosition(null, popover, viewport)).toEqual({ top: 320, left: 440 });
  });
});
