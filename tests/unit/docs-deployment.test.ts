import { describe, expect, it } from "vitest";

import { docsHomeSlug, shownInDeployment } from "@/lib/docs/deployment";

describe("Documentație per deployment", () => {
  it("hides the demo section in the main app, and nothing else", () => {
    expect(shownInDeployment("/documentatie/demo", false)).toBe(false);
    expect(shownInDeployment("/documentatie/demo/configurator-demo", false)).toBe(false);
    expect(shownInDeployment("/documentatie", false)).toBe(true);
    expect(shownInDeployment("/documentatie/platforma", false)).toBe(true);
    expect(shownInDeployment("/documentatie/primii-pasi/cabinetul-demo", false)).toBe(true);
    // A prefix is a path segment, not a string prefix.
    expect(shownInDeployment("/documentatie/demonstratie", false)).toBe(true);
  });

  it("starts the demo with its own welcome and hides what does not apply", () => {
    expect(shownInDeployment("/documentatie/demo", true)).toBe(true);
    expect(shownInDeployment("/documentatie", true)).toBe(false);
    expect(shownInDeployment("/documentatie/platforma/clienti", true)).toBe(false);
    expect(shownInDeployment("/documentatie/configurare-cabinet/abonament", true)).toBe(false);
    expect(shownInDeployment("/documentatie/primii-pasi/cabinetul-demo", true)).toBe(false);
    expect(shownInDeployment("/documentatie/pacienti/fisa-medicala", true)).toBe(true);
  });

  it("opens the demo welcome page at /documentatie", () => {
    expect(docsHomeSlug(undefined, true)).toEqual(["demo"]);
    expect(docsHomeSlug([], true)).toEqual(["demo"]);
    expect(docsHomeSlug(["pacienti"], true)).toEqual(["pacienti"]);
    expect(docsHomeSlug(undefined, false)).toBeUndefined();
  });
});
