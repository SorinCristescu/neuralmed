// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BarChartInteractive } from "@/components/features/reports/charts/BarChartInteractive";
import { TooltipProvider } from "@/components/ui/tooltip";

// Contextual hints on Rapoarte (#201): a chart's series switches say what
// they put on the chart.

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("pointer: fine"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
});
afterEach(cleanup);

describe("BarChartInteractive", () => {
  it("names the series each switch puts on the chart", async () => {
    render(
      <TooltipProvider>
        <BarChartInteractive
          title="Canale de programare"
          data={[{ date: "2026-10-01", portal: 2, direct: 1 }]}
          series={[
            { key: "portal", label: "Portal", color: "#000" },
            { key: "direct", label: "Venit direct", color: "#111" },
          ] as never}
          bucket={"day" as never}
        />
      </TooltipProvider>,
    );
    const direct = screen.getByRole("button", { name: /Venit direct/ });
    await act(async () => direct.focus());
    expect((await screen.findByRole("tooltip")).textContent).toBe("Arătați în grafic: Venit direct");
  });
});
