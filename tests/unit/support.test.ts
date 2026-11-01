import { describe, expect, it } from "vitest";

import {
  SUPPORT_ATTACHMENT_MAX_BYTES,
  SUPPORT_BODY_MAX,
  checkAttachments,
  SUPPORT_SUBJECT_MAX,
  cleanPagePath,
  formatTicketNumber,
  parseNewTicket,
  parseReply,
} from "@/features/support/support";

// Suport (docs/plans/suport-cabinete.md, #224): what a cabinet admin may send.

const valid = { category: "bug", subject: "  Calendarul nu se încarcă ", body: " Apare o eroare. ", pagePath: "/appointments" };

describe("parseNewTicket", () => {
  it("accepts a complete sesizare and trims it", () => {
    expect(parseNewTicket(valid)).toEqual({
      ok: true,
      value: { category: "bug", subject: "Calendarul nu se încarcă", body: "Apare o eroare.", pagePath: "/appointments" },
    });
  });

  it("refuses an unknown type, an empty subject or description, and says which", () => {
    expect(parseNewTicket({ ...valid, category: "complaint" })).toMatchObject({ ok: false, field: "category" });
    expect(parseNewTicket({ ...valid, subject: "   " })).toMatchObject({ ok: false, field: "subject" });
    expect(parseNewTicket({ ...valid, body: "" })).toMatchObject({ ok: false, field: "body" });
  });

  it("refuses text over the limits", () => {
    expect(parseNewTicket({ ...valid, subject: "a".repeat(SUPPORT_SUBJECT_MAX + 1) })).toMatchObject({ ok: false, field: "subject" });
    expect(parseNewTicket({ ...valid, body: "a".repeat(SUPPORT_BODY_MAX + 1) })).toMatchObject({ ok: false, field: "body" });
  });

  it("accepts the four types, a new feature included", () => {
    for (const category of ["bug", "improvement", "feature", "question"]) {
      expect(parseNewTicket({ ...valid, category }).ok, category).toBe(true);
    }
  });

  it("keeps the screen optional", () => {
    const r = parseNewTicket({ ...valid, pagePath: "" });
    expect(r.ok && r.value.pagePath).toBeNull();
  });
});

describe("cleanPagePath", () => {
  it("keeps an in-app path, without query or fragment", () => {
    expect(cleanPagePath("/patients/123?tab=fisa#x")).toBe("/patients/123");
    expect(cleanPagePath(" /appointments ")).toBe("/appointments");
  });

  it("drops anything that is not an in-app path", () => {
    for (const p of ["", "   ", "https://evil.example/x", "//evil.example", "patients", null, undefined, 42]) {
      expect(cleanPagePath(p), String(p)).toBeNull();
    }
    expect(cleanPagePath(`/${"a".repeat(400)}`)).toHaveLength(300);
  });
});

describe("parseReply", () => {
  it("trims, and refuses empty or too long", () => {
    expect(parseReply("  Mulțumesc ")).toBe("Mulțumesc");
    expect(parseReply("   ")).toBeNull();
    expect(parseReply("a".repeat(SUPPORT_BODY_MAX + 1))).toBeNull();
    expect(parseReply(undefined)).toBeNull();
  });
});

describe("formatTicketNumber", () => {
  it("names a sesizare S-0042, wider past 9999", () => {
    expect(formatTicketNumber(42)).toBe("S-0042");
    expect(formatTicketNumber(1)).toBe("S-0001");
    expect(formatTicketNumber(12345)).toBe("S-12345");
  });
});

describe("checkAttachments", () => {
  const png = { mime: "image/png", size: 200_000 };
  it("accepts up to 3 PNG or JPEG images of at most 5 MB", () => {
    expect(checkAttachments([])).toBeNull();
    expect(checkAttachments([png, { mime: "image/jpeg", size: SUPPORT_ATTACHMENT_MAX_BYTES }, png])).toBeNull();
  });
  it("refuses more than 3, another type, an empty or too large file", () => {
    expect(checkAttachments([png, png, png, png])).toMatch(/cel mult 3/);
    expect(checkAttachments([{ mime: "application/pdf", size: 10 }])).toMatch(/PNG sau JPEG/);
    expect(checkAttachments([{ mime: "image/png", size: 0 }])).toMatch(/gol/);
    expect(checkAttachments([{ mime: "image/png", size: SUPPORT_ATTACHMENT_MAX_BYTES + 1 }])).toMatch(/5 MB/);
  });
});
