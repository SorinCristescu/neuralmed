import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { monthlyEmailBody } from "@/inngest/monthly-report";

// The monthly report e-mail (TASK-071) after 7.10: cabinets no longer
// invoice patients, so it carries the appointments only.

describe("monthlyEmailBody", () => {
  const body = monthlyEmailBody("Cabinet Test", { month: "2026-10", appointments: 42, noShow: 3, cancelled: 5 });

  it("gives the month's appointments", () => {
    expect(body).toContain("Raport lunar 2026-10 — Cabinet Test");
    expect(body).toContain("Programări: 42 (neprezentări: 3, anulate: 5)");
  });

  it("says nothing about invoices or payments", () => {
    expect(body).not.toMatch(/factur|încasat|RON/i);
  });
});
