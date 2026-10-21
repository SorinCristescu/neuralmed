import { describe, expect, it } from "vitest";

import { lastNavigation, withOrigin } from "@/features/assistant/navigation/cards";

// The client opens the screen an answer navigated to: only in-app paths,
// the last navigation when there are several, and it remembers where the
// doctor was for "Înapoi".

const nav = (href: string, label = "Ecran") => ({ tool: "openScreen", data: { kind: "navigate", href, label } });

describe("lastNavigation", () => {
  it("takes the last in-app navigation", () => {
    expect(lastNavigation([nav("/patients/1"), { tool: "getSchedule", data: {} }, nav("/appointments", "Programări")])).toEqual({
      href: "/appointments",
      label: "Programări",
    });
  });

  it("ignores refusals, other tools and anything that leaves the app", () => {
    expect(lastNavigation([{ tool: "openScreen", data: { kind: "refused", error: "x" } }])).toBeNull();
    expect(lastNavigation([{ tool: "getSchedule", data: { kind: "navigate", href: "/x", label: "x" } }])).toBeNull();
    for (const href of ["https://evil.example", "//evil.example", "javascript:alert(1)", "/\\evil.example"]) {
      expect(lastNavigation([nav(href)]), href).toBeNull();
    }
  });
});

describe("withOrigin", () => {
  it("stamps where the doctor was on the navigation cards only", () => {
    const cards = withOrigin([nav("/patients/1"), { tool: "getSchedule", data: { items: [] } }], "/dashboard?x=1");
    expect(cards[0].data).toMatchObject({ href: "/patients/1", from: "/dashboard?x=1" });
    expect(cards[1].data).toEqual({ items: [] });
  });
});
