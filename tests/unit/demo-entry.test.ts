import { describe, expect, it } from "vitest";

import { demoEntryUrl, demoLandingPath } from "@/lib/demo/entry";

// The way into the demo deployment (src/app/(public)/demo/intra): the ticket
// rides in the URL fragment. The first time a prospect's link is opened, the
// demo starts on Documentație (Bun venit), whatever the browser remembers.

const BASE = "https://demo.neuralmed.io";
const hashOf = (url: string) => new URLSearchParams(url.split("#")[1]);

describe("demoEntryUrl", () => {
  it("puts the ticket in the fragment, never in the query", () => {
    const url = demoEntryUrl(BASE, "tk/+=", {});
    expect(url.startsWith(`${BASE}/demo/intra#`)).toBe(true);
    expect(hashOf(url).get("t")).toBe("tk/+=");
  });

  it("marks a prospect, and the first open of their link", () => {
    expect(hashOf(demoEntryUrl(BASE, "tk", { prospect: true })).get("p")).toBe("1");
    expect(hashOf(demoEntryUrl(BASE, "tk", { prospect: true })).get("w")).toBeNull();
    expect(hashOf(demoEntryUrl(BASE, "tk", { prospect: true, firstOpen: true })).get("w")).toBe("1");
  });

  it("adds nothing for staff", () => {
    const hash = hashOf(demoEntryUrl(BASE, "tk", {}));
    expect(hash.get("p")).toBeNull();
    expect(hash.get("w")).toBeNull();
  });
});

describe("demoLandingPath", () => {
  it("opens Documentație on the first open of a link", () => {
    expect(demoLandingPath(hashOf(demoEntryUrl(BASE, "tk", { prospect: true, firstOpen: true })))).toBe("/documentatie");
  });

  it("opens Azi otherwise", () => {
    expect(demoLandingPath(hashOf(demoEntryUrl(BASE, "tk", { prospect: true })))).toBe("/dashboard");
    expect(demoLandingPath(new URLSearchParams(""))).toBe("/dashboard");
  });
});
