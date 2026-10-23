// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/patients/server/duplicate-actions", () => ({ flagDuplicate: vi.fn(), rejectDuplicate: vi.fn() }));
vi.mock("@/features/schedule/server/actions", () => ({ searchPatientsForBooking: vi.fn() }));

import { flagLine, type DuplicateNotice } from "@/components/features/patients/DuplicatePanel";

// The Fișă says why a Posibil duplicat was flagged, and when.

const notice = (over: Partial<DuplicateNotice>): DuplicateNotice => ({
  id: "d",
  reason: null,
  flaggedByName: null,
  createdAt: "2026-10-21T10:00:00Z",
  other: { id: "p", fullName: "Ion Pop", phone: "+40722111222", dateOfBirth: null },
  ...over,
});

describe("flagLine", () => {
  it("names the system's reason", () => {
    expect(flagLine(notice({ reason: "same-phone" }))).toBe("Același telefon, nume asemănător · 21 oct 2026");
    expect(flagLine(notice({ reason: "same-name-dob" }))).toMatch(/^Același nume, aceeași dată a nașterii/);
    expect(flagLine(notice({ reason: "unsure-match" }))).toMatch(/^Recepția AI nu l-a putut potrivi sigur/);
  });

  it("names the member who flagged it by hand", () => {
    expect(flagLine(notice({ flaggedByName: "Maria Ilie" }))).toMatch(/^Semnalat de Maria Ilie · /);
    expect(flagLine(notice({}))).toMatch(/^Semnalat de un membru al cabinetului/);
  });
});
