// @vitest-environment jsdom

import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ isSignedIn: false }),
  useClerk: () => ({ signOut: () => undefined }),
}));
vi.mock("@/components/theme-provider", () => ({
  useTheme: () => ({ theme: "light", setTheme: () => undefined }),
}));

import { LandingFooter } from "@/components/features/marketing/chrome";
import { LegalPage } from "@/components/features/marketing/pages/legal";
import { LEGAL_DOCS } from "@/components/features/marketing/legal-content";
import { LEGAL_VERSION } from "@/components/features/marketing/legal-content/company";

// The public legal pages (privacy, terms, DPA) and the footer links to them.

afterEach(cleanup);
window.matchMedia ??= (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as never;

describe("legal pages", () => {
  it("the footer links to all three legal pages", () => {
    const { container } = render(<LandingFooter />);
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    for (const href of ["/confidentialitate", "/termeni", "/dpa"]) expect(hrefs).toContain(href);
  });

  it.each(LEGAL_DOCS.map((d) => [d.slug, d] as const))("%s renders every section in RO and EN", (_slug, doc) => {
    const { container } = render(<LegalPage doc={doc} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    for (const s of doc.sections) {
      const section = container.querySelector(`section#${s.id}`);
      expect(section, s.id).not.toBeNull();
      expect(section!.querySelector('h2 [data-l="ro"]')?.textContent).toBe(s.title.ro);
      expect(section!.querySelector('h2 [data-l="en"]')?.textContent).toBe(s.title.en);
      // The table of contents points at the section.
      expect(container.querySelector(`nav a[href="#${s.id}"]`), s.id).not.toBeNull();
    }
    expect(container.textContent).toContain(LEGAL_VERSION.updated);
  });

  it("shows the draft notice while counsel has not approved the texts", () => {
    render(<LegalPage doc={LEGAL_DOCS[0]} />);
    expect(screen.getByRole("note").textContent).toMatch(/verificare juridică/);
  });

  it("no legal text still mentions zero retention before it is verified", () => {
    // dpa-register.md: zero retention on Anthropic/ElevenLabs is unverified.
    expect(JSON.stringify(LEGAL_DOCS)).not.toMatch(/zero retention|fără păstrarea datelor/i);
  });
});
