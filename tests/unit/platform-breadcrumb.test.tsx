// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BreadcrumbTabProvider, useBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { TrailTabs } from "@/components/features/nav/TrailTabs";
import { platformSection } from "@/components/features/platform-nav/PlatformSidebarNav";
import { NMTabsContent, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";

// Platform top bar: "Platformă › <page> › <tab>". The page comes from the
// platform nav; the tab is reported by TrailTabs.

afterEach(cleanup);

describe("platformSection", () => {
  it("maps a platform path, nested or not, to its nav item", () => {
    expect(platformSection("/platform/databases")).toEqual({ href: "/platform/databases", label: "Baze de date" });
    expect(platformSection("/platform/databases/anomalies")?.label).toBe("Baze de date");
    expect(platformSection("/platform/settings")?.label).toBe("Echipa");
    expect(platformSection("/platform/profile")?.label).toBe("Profil");
    expect(platformSection("/platform/documentatie")).toBeNull();
    expect(platformSection("/platform/unknown")).toBeNull();
  });
});

function Trail() {
  return <p data-testid="trail">{useBreadcrumbTrail().join(" › ")}</p>;
}

describe("TrailTabs", () => {
  it("reports the open tab to the breadcrumb", () => {
    render(
      <BreadcrumbTabProvider>
        <Trail />
        <TrailTabs defaultValue="voci" labels={{ voci: "Voci", "cereri-demo": "Cereri demo" }}>
          <NMTabsList>
            <NMTabsTrigger value="voci">Voci</NMTabsTrigger>
            <NMTabsTrigger value="cereri-demo">Cereri demo</NMTabsTrigger>
          </NMTabsList>
          <NMTabsContent value="voci">v</NMTabsContent>
          <NMTabsContent value="cereri-demo">c</NMTabsContent>
        </TrailTabs>
      </BreadcrumbTabProvider>,
    );
    expect(screen.getByTestId("trail").textContent).toBe("Voci");
    // Radix tabs activate on mousedown.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Cereri demo" }));
    expect(screen.getByTestId("trail").textContent).toBe("Cereri demo");
  });
});
