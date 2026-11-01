// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NotificationList } from "@/components/features/notifications/NotificationList";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { CenterItem } from "@/features/notifications/center";

// The bell's list (#180): groups, the unread mark as a control, open and close.

afterEach(cleanup);

const NOW = new Date("2026-11-02T10:00:00Z");
const items: CenterItem[] = [
  { id: "t1", priority: "high", title: "Alertă urgență", detail: "Ion Pop", href: "/dashboard", createdAt: "2026-11-01T08:00:00Z", dismissible: true, read: true },
  { id: "event:e1", priority: "normal", title: "Programare nouă din portal", detail: "Ana Ene · 12.11, 10:30", href: "/appointments?date=2026-11-12", createdAt: "2026-11-02T07:00:00Z", dismissible: false, read: false },
];

function renderList() {
  const handlers = { onOpen: vi.fn(), onMarkRead: vi.fn(), onDismiss: vi.fn() };
  render(
    <TooltipProvider>
      <NotificationList items={items} now={NOW} {...handlers} />
    </TooltipProvider>,
  );
  return handlers;
}

describe("NotificationList", () => {
  it("shows Urgente before Azi", () => {
    renderList();
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(headings[0]).toMatch(/^Urgente/);
    expect(headings[1]).toMatch(/^Azi/);
  });

  it("an unread item has a mark that reads it; a read one has none", () => {
    const h = renderList();
    expect(screen.queryByRole("button", { name: "Marchează ca citit: Alertă urgență" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Marchează ca citit: Programare nouă din portal" }));
    expect(h.onMarkRead).toHaveBeenCalledWith(items[1]);
  });

  it("opens an item and closes a task", () => {
    const h = renderList();
    fireEvent.click(screen.getByRole("button", { name: /Programare nouă din portal.*Ana Ene/ }));
    expect(h.onOpen).toHaveBeenCalledWith(items[1]);
    fireEvent.click(screen.getByRole("button", { name: "Închide: Alertă urgență" }));
    expect(h.onDismiss).toHaveBeenCalledWith(items[0]);
    // Only tasks can be closed.
    expect(screen.queryByRole("button", { name: "Închide: Programare nouă din portal" })).toBeNull();
  });
});
