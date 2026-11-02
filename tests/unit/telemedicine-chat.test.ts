import { describe, expect, it } from "vitest";

import { chatOpen, CHAT_MAX_FILES, checkChatFiles, safeFileName } from "@/features/telemedicine/chat";

// The chat of a Teleconsultație (#254, Q-B11): open from the booking until
// the call ends; images and PDFs, at most 3 per message, 10 MB each.

const endsAt = new Date("2026-11-06T08:00:00Z");
const at = (iso: string) => new Date(iso);

describe("chatOpen", () => {
  it("is open from the booking until the call ends", () => {
    expect(chatOpen({ status: "booked", endsAt, outcome: null }, at("2026-11-01T10:00:00Z"))).toBe(true);
    expect(chatOpen({ status: "confirmed", endsAt, outcome: null }, at("2026-11-06T08:29:00Z"))).toBe(true);
  });
  it("closes with the outcome, the window, or a cancellation", () => {
    expect(chatOpen({ status: "confirmed", endsAt, outcome: "completed" }, at("2026-11-06T07:50:00Z"))).toBe(false);
    expect(chatOpen({ status: "confirmed", endsAt, outcome: null }, at("2026-11-06T08:30:00Z"))).toBe(false);
    expect(chatOpen({ status: "cancelled", endsAt, outcome: null }, at("2026-11-01T10:00:00Z"))).toBe(false);
  });
});

describe("checkChatFiles", () => {
  const ok = { mime: "image/jpeg", size: 1000, name: "a.jpg" };
  it("takes images and PDFs, at most 3, 10 MB each", () => {
    expect(CHAT_MAX_FILES).toBe(3);
    expect(checkChatFiles([ok, { ...ok, mime: "application/pdf" }, { ...ok, mime: "image/png" }])).toBeNull();
    expect(checkChatFiles([ok, ok, ok, ok])).toBe("Atașați cel mult 3 fișiere.");
    expect(checkChatFiles([{ ...ok, mime: "image/gif" }])).toBe("Atașați doar imagini (JPEG, PNG) sau PDF.");
    expect(checkChatFiles([{ ...ok, size: 10 * 1024 * 1024 + 1 }])).toBe("Un fișier are cel mult 10 MB.");
    expect(checkChatFiles([{ ...ok, size: 0 }])).toBe("Un fișier este gol.");
  });
});

describe("safeFileName", () => {
  it("keeps the name, drops the path and anything odd, and caps the length", () => {
    expect(safeFileName("C:\\poze\\analize iunie.pdf")).toBe("analize iunie.pdf");
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName("<script>.png")).toBe("script.png");
    expect(safeFileName("")).toBe("fișier");
    expect(safeFileName("a".repeat(300) + ".pdf").length).toBeLessThanOrEqual(120);
  });
});
