// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { NMButton } from "@/components/nm/button";
import { NMDialog, NMDialogContent, NMDialogTitle, NMDialogTrigger } from "@/components/nm/dialog";
import { NMSwitch } from "@/components/nm/switch";
import { NMTabs, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";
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

  it("passes a parent Slot's props on to the real control (a dialog trigger still opens)", async () => {
    // What a Server Component sends for <DialogTrigger asChild><NMButton hint>:
    // NMButton has already run on the server, so the trigger's child is the
    // Hint element itself, and the trigger's onClick lands on Hint.
    inShell(
      <NMDialog>
        <NMDialogTrigger asChild>
          <Hint text="Deschide fereastra">
            <button>Pacient sosit</button>
          </Hint>
        </NMDialogTrigger>
        <NMDialogContent>
          <NMDialogTitle>Fereastra</NMDialogTitle>
        </NMDialogContent>
      </NMDialog>,
    );
    await act(async () => screen.getByRole("button", { name: "Pacient sosit" }).click());
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("passes a parent Slot's props on outside the shell too", async () => {
    render(
      <NMDialog>
        <NMDialogTrigger asChild>
          <Hint text="Deschide fereastra">
            <button>Pacient sosit</button>
          </Hint>
        </NMDialogTrigger>
        <NMDialogContent>
          <NMDialogTitle>Fereastra</NMDialogTitle>
        </NMDialogContent>
      </NMDialog>,
    );
    await act(async () => screen.getByRole("button", { name: "Pacient sosit" }).click());
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("lets a hinted element inside another hinted one show its own hint", async () => {
    inShell(
      <Hint text="Detaliile programării">
        <div role="button" tabIndex={0}>
          Ana Pop
          <Hint text="Programată de pacient, din portal">
            <span>icon</span>
          </Hint>
        </div>
      </Hint>,
    );
    fireEvent.pointerMove(screen.getByText("icon"), { pointerType: "mouse" });
    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "Programată de pacient, din portal",
    );
  });

  it("does not block the hint around it when it has nothing to say itself", async () => {
    inShell(
      <Hint text="Fișa pacientului">
        <a href="/p">
          <Hint text={undefined}>
            <span>badge</span>
          </Hint>
        </a>
      </Hint>,
    );
    fireEvent.pointerMove(screen.getByText("badge"), { pointerType: "mouse" });
    expect((await screen.findByRole("tooltip")).textContent).toBe("Fișa pacientului");
  });

  it("exports only the component, so a Server Component never calls into this client module", async () => {
    // NMButton renders in Server Components too; a helper exported from this
    // "use client" file and called there crashes the page at render time.
    expect(Object.keys(await import("@/components/ui/hint"))).toEqual(["Hint"]);
  });

  it("renders the bare trigger outside a TooltipProvider instead of crashing", () => {
    render(
      <Hint text="Explicație">
        <button>Acțiune</button>
      </Hint>,
    );
    expect(screen.getByRole("button", { name: "Acțiune" })).toBeTruthy();
  });

  it("explains a disabled trigger when asked to, through a focusable stand-in", async () => {
    inShell(
      <Hint text="Completați diagnosticul ca să puteți semna" explainDisabled>
        <button disabled>Semnează</button>
      </Hint>,
    );
    const wrapper = screen.getByRole("button", { name: "Semnează" }).parentElement!;
    await focus(wrapper);
    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "Completați diagnosticul ca să puteți semna",
    );
  });

  it("keeps the same button element when it turns disabled, so focus stays put", async () => {
    function Toggle({ disabled }: { disabled: boolean }) {
      return (
        <Hint text="Explicație" explainDisabled>
          <button disabled={disabled}>Trimite</button>
        </Hint>
      );
    }
    const { rerender } = inShell(<Toggle disabled={false} />);
    const before = screen.getByRole("button", { name: "Trimite" });
    rerender(
      <TooltipProvider>
        <Toggle disabled />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Trimite" })).toBe(before);
  });

  it("keeps the same element when its text comes and goes", async () => {
    function Maybe({ text }: { text?: string }) {
      return (
        <Hint text={text}>
          <button>Acțiune</button>
        </Hint>
      );
    }
    const { rerender } = inShell(<Maybe />);
    const before = screen.getByRole("button");
    rerender(
      <TooltipProvider>
        <Maybe text="Acum are un sfat" />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button")).toBe(before);
  });

  it("opens nothing, and points at nothing, when there is no text", async () => {
    inShell(
      <Hint text={undefined}>
        <button>Acțiune</button>
      </Hint>,
    );
    const button = screen.getByRole("button");
    await focus(button);
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(button.getAttribute("aria-describedby")).toBeNull();
  });
});

describe("NMButton hint", () => {
  it("says why it is disabled while disabled, and what it does otherwise", async () => {
    function Sign({ disabled }: { disabled: boolean }) {
      return (
        <NMButton
          disabled={disabled}
          hint="Fișa devine definitivă"
          disabledHint="Completați diagnosticul ca să puteți semna"
        >
          Semnează
        </NMButton>
      );
    }
    const { rerender } = inShell(<Sign disabled />);
    await focus(screen.getByRole("button").parentElement!);
    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "Completați diagnosticul ca să puteți semna",
    );
    rerender(
      <TooltipProvider>
        <Sign disabled={false} />
      </TooltipProvider>,
    );
    await act(async () => screen.getByRole("button").parentElement!.blur());
    await focus(screen.getByRole("button"));
    expect((await screen.findByRole("tooltip")).textContent).toBe("Fișa devine definitivă");
  });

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

  // The tooltip trigger stamps its own data-state ("closed") on the control.
  // On a tab or a switch that hid the active tab's blue bar and the switch's
  // "on" look, both styled off the control's own data-state.
  it("leaves a hinted tab's and switch's own state alone", () => {
    inShell(
      <>
        <NMTabs value="b">
          <NMTabsList>
            <NMTabsTrigger value="a" hint="Primul">A</NMTabsTrigger>
            <NMTabsTrigger value="b" hint="Al doilea">B</NMTabsTrigger>
          </NMTabsList>
        </NMTabs>
        <Hint text="Pornește">
          <NMSwitch checked aria-label="Comutator" />
        </Hint>
      </>,
    );
    expect(screen.getByRole("tab", { name: "B" }).getAttribute("data-state")).toBe("active");
    expect(screen.getByRole("tab", { name: "A" }).getAttribute("data-state")).toBe("inactive");
    expect(screen.getByRole("switch", { name: "Comutator" }).getAttribute("data-state")).toBe("checked");
  });
});
