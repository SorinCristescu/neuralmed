// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { searchWithParam, tabFrom, useUrlTab } from "@/lib/url-tab";

// Tabs that follow the URL (docs/plans/asistent-ghid-si-navigare.md, B): the
// URL is the initial state, a tab change replaces it, an unknown value falls
// back to the default.

const search = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search.value) }));

afterEach(() => {
  search.value = "";
  vi.restoreAllMocks();
});

describe("tabFrom", () => {
  it("takes an allowed value and falls back on anything else", () => {
    const allowed = ["fisa", "analize"] as const;
    expect(tabFrom("analize", allowed, "fisa")).toBe("analize");
    expect(tabFrom("cont", allowed, "fisa")).toBe("fisa");
    expect(tabFrom(null, allowed, "fisa")).toBe("fisa");
  });
});

describe("searchWithParam", () => {
  it("sets the param, keeps the others, and drops it at the default", () => {
    expect(searchWithParam("?visit=v1", "tab", "analize", "fisa")).toBe("?visit=v1&tab=analize");
    expect(searchWithParam("?tab=analize&visit=v1", "tab", "fisa", "fisa")).toBe("?visit=v1");
    expect(searchWithParam("", "tab", "fisa", "fisa")).toBe("");
  });
});

describe("useUrlTab", () => {
  it("reads the tab from the URL and replaces the URL on change", () => {
    search.value = "tab=membri";
    const replace = vi.spyOn(window.history, "replaceState");
    const { result } = renderHook(() => useUrlTab(["date-organizatie", "membri"], "date-organizatie"));
    expect(result.current[0]).toBe("membri");
    act(() => result.current[1]("date-organizatie"));
    expect(replace).toHaveBeenCalledWith(null, "", `${window.location.pathname}`);
  });

  it("ignores a tab this viewer does not have", () => {
    search.value = "tab=facturi";
    const { result } = renderHook(() => useUrlTab(["date-organizatie", "membri"], "date-organizatie"));
    expect(result.current[0]).toBe("date-organizatie");
  });
});
