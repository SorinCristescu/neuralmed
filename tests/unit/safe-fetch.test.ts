import { describe, expect, it, vi } from "vitest";

import { assertSafeUrl, isBlockedAddress, safeFetch, SafeFetchError } from "@/lib/net/safe-fetch";

// Workflow HTTP calls never reach NeuralMed's own network (step 13).

const resolveTo = (...ips: string[]) => async () => ips;

describe("isBlockedAddress", () => {
  it("blocks private, loopback, link-local, CGNAT and multicast ranges", () => {
    for (const ip of [
      "10.0.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.5.4",
      "192.168.1.1",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it("allows public addresses", () => {
    for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111"]) expect(isBlockedAddress(ip), ip).toBe(false);
  });
});

describe("assertSafeUrl", () => {
  it("wants https on the standard port, without credentials", async () => {
    await expect(assertSafeUrl("http://example.com", resolveTo("93.184.216.34"))).rejects.toThrow(/https/);
    await expect(assertSafeUrl("https://example.com:8443", resolveTo("93.184.216.34"))).rejects.toThrow(/443/);
    await expect(assertSafeUrl("https://u:p@example.com", resolveTo("93.184.216.34"))).rejects.toThrow(/utilizator/);
    await expect(assertSafeUrl("https://example.com/x", resolveTo("93.184.216.34"))).resolves.toBeInstanceOf(URL);
  });

  it("refuses a host that resolves to an internal address, even once", async () => {
    await expect(assertSafeUrl("https://evil.test", resolveTo("93.184.216.34", "10.0.0.5"))).rejects.toThrow(SafeFetchError);
    await expect(assertSafeUrl("https://[::1]/", resolveTo())).rejects.toThrow(/internă/);
    await expect(assertSafeUrl("https://nowhere.test", resolveTo())).rejects.toThrow(/nu există/);
  });
});

describe("safeFetch", () => {
  it("re-checks every redirect", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://internal.test/" } }));
    const resolve = async (host: string) => (host === "internal.test" ? ["10.1.1.1"] : ["93.184.216.34"]);
    await expect(safeFetch("https://public.test", {}, { resolve, fetchFn: fetchFn as unknown as typeof fetch })).rejects.toThrow(
      /internă/,
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("caps the response body at 1 MB", async () => {
    const big = "x".repeat(1024 * 1024 + 10);
    const fetchFn = vi.fn(async () => new Response(big, { status: 200 }));
    const res = await safeFetch("https://public.test", {}, { resolve: resolveTo("93.184.216.34"), fetchFn: fetchFn as unknown as typeof fetch });
    expect(res.truncated).toBe(true);
    expect(res.body.length).toBeLessThanOrEqual(1024 * 1024);
  });
});
