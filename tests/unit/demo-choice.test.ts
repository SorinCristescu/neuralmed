import { describe, expect, it } from "vitest";

import { demoChoiceIssue, demoChoiceIssues, onsiteAvailable } from "@/features/platform/demoSchema";

// Demo type (tier1.demo_requests.demo_type): which extra fields each choice
// makes required. The form and requestDemo share this rule.

const TODAY = "2026-10-21"; // a Wednesday
const base = { city: "București", address: "", preferredDates: [] as string[], preferredSlots: [] as string[] };

describe("onsiteAvailable", () => {
  it("is București only, for now", () => {
    expect(onsiteAvailable("București")).toBe(true);
    expect(onsiteAvailable("Cluj-Napoca")).toBe(false);
  });
});

describe("demoChoiceIssue", () => {
  it("link needs nothing more", () => {
    expect(demoChoiceIssue({ ...base, demoType: "link", city: "Iași" }, TODAY)).toBeNull();
  });

  it("online needs days and at least one time slot", () => {
    expect(demoChoiceIssue({ ...base, demoType: "online" }, TODAY)?.field).toBe("preferredDates");
    expect(demoChoiceIssue({ ...base, demoType: "online", preferredDates: ["2026-10-22"] }, TODAY)?.field).toBe(
      "preferredSlots",
    );
    expect(
      demoChoiceIssue({ ...base, demoType: "online", preferredDates: ["2026-10-22"], preferredSlots: ["09-12"] }, TODAY),
    ).toBeNull();
  });

  it("online rejects unknown slots and invalid days", () => {
    expect(
      demoChoiceIssue({ ...base, demoType: "online", preferredDates: ["2026-10-22"], preferredSlots: ["18-21"] }, TODAY)
        ?.field,
    ).toBe("preferredSlots");
    expect(
      demoChoiceIssue({ ...base, demoType: "online", preferredDates: ["2026-10-24"], preferredSlots: ["09-12"] }, TODAY)
        ?.field,
    ).toBe("preferredDates");
  });

  it("onsite needs București, the address and days", () => {
    const ok = { ...base, demoType: "onsite" as const, address: "Str. Exemplu 10", preferredDates: ["2026-10-22"] };
    expect(demoChoiceIssue(ok, TODAY)).toBeNull();
    expect(demoChoiceIssue({ ...ok, city: "Cluj-Napoca" }, TODAY)?.field).toBe("demoType");
    expect(demoChoiceIssue({ ...ok, address: " " }, TODAY)?.field).toBe("address");
    expect(demoChoiceIssue({ ...ok, preferredDates: [] }, TODAY)?.field).toBe("preferredDates");
  });
});

describe("demoChoiceIssues", () => {
  it("lists every missing field at once, so the form can mark them together", () => {
    expect(demoChoiceIssues({ ...base, demoType: "online" }, TODAY).map((i) => i.field)).toEqual([
      "preferredDates",
      "preferredSlots",
    ]);
    expect(demoChoiceIssues({ ...base, demoType: "onsite" }, TODAY).map((i) => i.field)).toEqual([
      "address",
      "preferredDates",
    ]);
  });
});
