// @vitest-environment jsdom

import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AccessEndedScreen, accessEndedReason } from "@/components/features/demo/AccessEndedScreen";

// The page a prospect sees when their demo link expired or was revoked: what
// happened, and the way to ask for a new link.

afterEach(cleanup);

describe("AccessEndedScreen", () => {
  it("says the link expired and points to the Contact page", () => {
    render(<AccessEndedScreen reason="expired" contactUrl="https://app.test/contact#demo" />);
    expect(screen.getByRole("heading", { name: "Linkul dumneavoastră a expirat" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Contactați-ne" }).getAttribute("href")).toBe(
      "https://app.test/contact#demo",
    );
    expect(screen.getByRole("link", { name: "contact@neuralmed.ro" }).getAttribute("href")).toMatch(/^mailto:/);
  });

  it("has its own words for a revoked link and for an access that ended in the demo", () => {
    render(<AccessEndedScreen reason="revoked" contactUrl="/contact#demo" />);
    expect(screen.getByRole("heading", { name: "Linkul dumneavoastră a fost dezactivat" })).toBeTruthy();
    cleanup();
    render(<AccessEndedScreen reason="ended" contactUrl="/contact#demo" />);
    expect(screen.getByText(/a expirat sau a fost dezactivat/)).toBeTruthy();
  });

  it("reads an unknown reason as an ended access", () => {
    expect(accessEndedReason("revoked")).toBe("revoked");
    expect(accessEndedReason("anything")).toBe("ended");
    expect(accessEndedReason(undefined)).toBe("ended");
  });
});
