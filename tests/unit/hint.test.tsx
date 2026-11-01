// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { NMButton } from "@/components/nm/button";
import { Hint } from "@/components/ui/hint";
import { TooltipProvider } from "@/components/ui/tooltip";

// Contextual hints (docs/plans/tooltipuri.md, #194). A hint opens on focus and
// hover, obeys the Profil → Preferințe opt-out, stays away from touch screens,
// and never crashes a surface that has no TooltipProvider (the patient portal
// is fenced off from the cabinet shell on purpose).

// Radix measures the open tooltip; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

function setPointer(fine: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("pointer: fine") ? fine : false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
}

function inShell(ui: React.ReactNode) {
  return render(<TooltipProvider>{ui}</TooltipProvider>);
}

async function focus(el: HTMLElement) {
  await act(async () => el.focus());
}

beforeEach(() => setPointer(true));
afterEach(() => {
  cleanup();
  document.cookie = "nm-tooltips=; path=/; max-age=0";
});

describe("Hint", () => {
  it("shows its text when the trigger gets keyboard focus", async () => {
    inShell(
      <Hint text="Se trimite rețeta către farmacie">
        <button>Trimite</button>
      </Hint>,
    );
    await focus(screen.getByRole("button", { name: "Trimite" }));
    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "Se trimite rețeta către farmacie",
    );
  });

  it("stays hidden when the member turned hints off", async () => {
    document.cookie = "nm-tooltips=off; path=/";
    inShell(
      <Hint text="Explicație">
        <button>Acțiune</button>
      </Hint>,
    );
    await focus(screen.getByRole("button"));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("stays hidden on a touch screen", async () => {
    setPointer(false);
    inShell(
      <Hint text="Explicație">
        <button>Acțiune</button>
      </Hint>,
    );
    await focus(screen.getByRole("button"));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("renders the bare trigger outside a TooltipProvider instead of crashing", () => {
    render(
      <Hint text="Explicație">
        <button>Acțiune</button>
      </Hint>,
    );
    expect(screen.getByRole("button", { name: "Acțiune" })).toBeTruthy();
  });

  it("still explains a disabled trigger, which cannot take focus itself", async () => {
    inShell(
      <Hint text="Completați diagnosticul ca să puteți semna">
        <button disabled>Semnează</button>
      </Hint>,
    );
    const wrapper = screen.getByRole("button", { name: "Semnează" }).parentElement!;
    await focus(wrapper);
    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "Completați diagnosticul ca să puteți semna",
    );
  });

  it("renders the child untouched when there is no text", () => {
    const { container } = inShell(
      <Hint text={undefined}>
        <button>Acțiune</button>
      </Hint>,
    );
    expect(container.innerHTML).toBe("<button>Acțiune</button>");
  });
});

describe("NMButton hint", () => {
  it("names an icon-only button after its hint", () => {
    inShell(
      <NMButton hint="Șterge rândul">
        <svg aria-hidden />
      </NMButton>,
    );
    expect(screen.getByRole("button", { name: "Șterge rândul" })).toBeTruthy();
  });

  it("keeps a labelled button's own name and adds the hint as a tooltip", async () => {
    inShell(<NMButton hint="Fișa devine definitivă">Semnează</NMButton>);
    const button = screen.getByRole("button", { name: "Semnează" });
    await focus(button);
    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "Fișa devine definitivă",
    );
  });
});
