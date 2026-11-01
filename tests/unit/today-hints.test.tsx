// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Contextual hints on Azi, Notificări and Mesaje (#196). Status badges and the
// sort control trade the browser's native title for the shared hint, so every
// explanation in the cabinet looks the same.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
  usePathname: () => "/dashboard",
}));

const { DayListHeader, DayRow } = await import("@/components/features/dashboard/DayList");
const { ReadinessBadge } = await import("@/components/features/onboarding/OutstandingWork");
const { MessageThread } = await import("@/components/features/messages/MessageThread");
const { NMDialog, NMDialogContent, NMDialogFooter, NMDialogTitle } = await import(
  "@/components/nm/dialog"
);
const { TooltipProvider } = await import("@/components/ui/tooltip");

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= () => {};

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("pointer: fine"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
});
afterEach(cleanup);

const inShell = (ui: React.ReactNode) => render(<TooltipProvider>{ui}</TooltipProvider>);

async function hintOf(el: HTMLElement): Promise<string> {
  await act(async () => el.focus());
  return (await screen.findByRole("tooltip")).textContent ?? "";
}

describe("Azi lists", () => {
  it("explains the sort order in a hint, not a native title", async () => {
    inShell(<DayListHeader title="Programările de azi" sort="asc" sortHref="/dashboard?o=desc" />);
    const link = screen.getByRole("link");
    expect(link.getAttribute("title")).toBeNull();
    expect(await hintOf(link)).toMatch(/cele mai vechi întâi/i);
  });

  it("says where a row leads beyond its hover label", async () => {
    inShell(
      <DayRow
        href="/visits/1"
        lead="09:00"
        title="Ana Pop"
        meta="Consult"
        badge="Schiță"
        hoverLabel="Vezi schița"
        hint="Verificați schița scrisă de scrib, corectați-o și confirmați nota"
      />,
    );
    expect(await hintOf(screen.getByRole("link"))).toMatch(/confirmați nota/);
  });

  it("explains a readiness badge in a hint, not a native title", async () => {
    inShell(<ReadinessBadge row={{ total: 2, pending: 1, inOfficeOnly: 0 } as never} />);
    const badge = screen.getByText(/În așteptare/).parentElement!;
    expect(badge.getAttribute("title")).toBeNull();
    fireEvent.pointerMove(badge, { pointerType: "mouse" });
    expect((await screen.findByRole("tooltip")).textContent).toMatch(/de acasă/);
  });
});

describe("dialog footer", () => {
  it("warns that closing drops what was not saved", async () => {
    inShell(
      <NMDialog open>
        <NMDialogContent>
          <NMDialogTitle>Titlu</NMDialogTitle>
          <NMDialogFooter />
        </NMDialogContent>
      </NMDialog>,
    );
    const close = screen.getAllByRole("button", { name: "Închide" }).find((b) => b.textContent === "Închide")!;
    expect(await hintOf(close)).toMatch(/nesalvate/);
  });
});

describe("message composer", () => {
  it("says why Trimite is disabled while the message is empty", async () => {
    inShell(
      <MessageThread
        messages={[]}
        mine="practice"
        unread={0}
        markRead={async () => ({ ok: true }) as never}
        send={async () => ({ ok: true }) as never}
        placeholder="Răspuns"
        empty="Niciun mesaj"
      />,
    );
    const send = screen.getByRole("button", { name: "Trimite" });
    expect(await hintOf(send.parentElement!)).toMatch(/Scrieți/);
  });
});
