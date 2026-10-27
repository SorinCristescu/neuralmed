// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ReadinessBadge } from "@/components/features/onboarding/OutstandingWork";
import { formsSectionState, readinessKind } from "@/features/onboarding/formsReadiness";

// Ticket #106: one rule for the forms' state, on the Azi list, the calendar
// card and the appointment dialog.

describe("the forms' state (#106)", () => {
  it("puts «la cabinet» before «în așteptare», and nothing assigned apart", () => {
    expect(readinessKind({ pending: 2, inOfficeOnly: 1, total: 3 })).toBe("in_office");
    expect(readinessKind({ pending: 2, inOfficeOnly: 0, total: 3 })).toBe("chaseable");
    expect(readinessKind({ pending: 0, inOfficeOnly: 0, total: 3 })).toBe("ready");
    expect(readinessKind({ pending: 0, inOfficeOnly: 0, total: 0 })).toBe("none");
    expect(readinessKind(null)).toBe("none");
  });

  it("shows the done list without a code, or the code with what is missing", () => {
    expect(formsSectionState([])).toEqual({ kind: "nothing" });
    const done = [{ status: "completed" }, { status: "waived" }];
    expect(formsSectionState(done)).toEqual({ kind: "done", forms: done });
    const mixed = [{ status: "completed" }, { status: "pending" }, { status: "in_progress" }];
    expect(formsSectionState(mixed)).toEqual({ kind: "missing", forms: [{ status: "pending" }, { status: "in_progress" }] });
  });

  it("draws the card's glyph with its meaning, and nothing without forms", () => {
    const { container, rerender } = render(<ReadinessBadge compact row={{ pending: 1, inOfficeOnly: 1, total: 2 }} />);
    expect(container.textContent).toContain("▲");
    expect(container.textContent).toContain("La cabinet · 1");
    rerender(<ReadinessBadge compact row={{ pending: 0, inOfficeOnly: 0, total: 2 }} />);
    expect(container.textContent).toContain("■");
    rerender(<ReadinessBadge compact row={{ pending: 0, inOfficeOnly: 0, total: 0 }} />);
    expect(container.textContent).toBe("");
    rerender(<ReadinessBadge compact row={null} />);
    expect(container.textContent).toBe("");
  });
});
