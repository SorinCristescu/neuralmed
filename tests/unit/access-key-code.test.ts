import { describe, expect, it } from "vitest";

import { accessKeyFromScan, practiceOfKey } from "@/features/onboarding/access-key-code";

// The tablet's «Scanează codul» reads a whole link off a QR; only the key in
// it may reach the server, and only when it looks like one of ours.

const PRACTICE = "0b6f8f2e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const KEY = `${PRACTICE}.Qm9vbGVhbnNfYXJlX2Z1bl9idXRfdGhpc19pc19hX2tleQ`;

describe("accessKeyFromScan", () => {
  it("takes the key out of the e-mail's link", () => {
    expect(accessKeyFromScan(`https://app.neuralmed.io/f/${KEY}`)).toBe(KEY);
    expect(accessKeyFromScan(`https://demo.neuralmed.io/f/${KEY}/`)).toBe(KEY);
  });

  it("accepts the link's path alone", () => {
    expect(accessKeyFromScan(`/f/${KEY}`)).toBe(KEY);
    expect(accessKeyFromScan(`/intake/${KEY}`)).toBeNull();
  });

  it("accepts a bare key", () => {
    expect(accessKeyFromScan(`  ${KEY}\n`)).toBe(KEY);
  });

  it("refuses anything else", () => {
    expect(accessKeyFromScan("")).toBeNull();
    expect(accessKeyFromScan("https://example.com/")).toBeNull();
    expect(accessKeyFromScan(`https://app.neuralmed.io/intake/${KEY}`)).toBeNull();
    expect(accessKeyFromScan(`not-a-uuid.${KEY.split(".")[1]}`)).toBeNull();
    expect(accessKeyFromScan(`${PRACTICE}.short`)).toBeNull();
    expect(accessKeyFromScan("WIFI:S:cabinet;T:WPA;P:secret;;")).toBeNull();
  });

  it("knows the key's practice before any lookup", () => {
    expect(practiceOfKey(KEY)).toBe(PRACTICE);
  });
});
