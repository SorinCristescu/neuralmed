// @vitest-environment jsdom

import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined, push: () => undefined }),
}));
vi.mock("@clerk/nextjs", () => ({ useClerk: () => ({ signOut: () => undefined }) }));

import { PreferencesSection } from "@/components/features/user/ProfileSections";

afterEach(cleanup);

// #167: the app is Romanian only. Profil › Preferințe offers theme and
// contextual hints, and no language choice.
describe("Profil › Preferințe", () => {
  it("offers theme and contextual hints", () => {
    render(<PreferencesSection />);
    expect(screen.getByRole("radiogroup", { name: "Temă" })).toBeTruthy();
    expect(screen.getByText("Sfaturi contextuale")).toBeTruthy();
  });

  it("has no language option", () => {
    render(<PreferencesSection />);
    expect(screen.queryByRole("radiogroup", { name: "Limbă" })).toBeNull();
    expect(screen.queryByText("Limbă")).toBeNull();
  });
});
