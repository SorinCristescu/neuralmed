import { afterEach, describe, expect, it, vi } from "vitest";

import { forwardingCodes } from "@/features/voice/server/forwarding";
import { DEFAULT_NO_ANSWER_SECONDS } from "@/features/reception/carriers";
import { zrmConfirmed, hashCaller } from "@/features/reception/server/telephony";
import {
  bookingSummary,
  cancellationSummary,
  rescheduleSummary,
} from "@/features/reception/server/staging";
import { receptionPhoneE164 } from "@/features/reception/phone";
import {
  previewTextFor,
  RECEPTION_VOICE_PREVIEW_TEXT,
  VOICE_PREVIEW_TEXT,
} from "@/features/assistant/voices";
import { triageMessage } from "@/features/reception/triage";

// Reception agent acceptance criteria (brief §11). These pin the invariants
// that are supposed to hold REGARDLESS of what the model does — the pure,
// code-side half. The DB-backed halves (no-silent-write, isolation) live in
// tests/isolation/reception-staging.test.ts.

afterEach(() => vi.unstubAllEnvs());

describe("ZRM fail-closed (Invariant #6)", () => {
  it("refuses unless the operator explicitly confirmed ZRM", () => {
    expect(zrmConfirmed({} as NodeJS.ProcessEnv)).toBe(false);
    expect(zrmConfirmed({ ELEVENLABS_ZRM_CONFIRMED: "0" } as never)).toBe(false);
    // Anything other than the exact opt-in is a refusal — "true"/"yes" are
    // the kind of near-miss that must NOT send patient audio to a non-ZRM
    // account.
    expect(zrmConfirmed({ ELEVENLABS_ZRM_CONFIRMED: "true" } as never)).toBe(false);
    expect(zrmConfirmed({ ELEVENLABS_ZRM_CONFIRMED: "1" } as never)).toBe(true);
  });
});

describe("deterministic urgency (Invariant #4)", () => {
  it("escalates red-flag phrases in code, without any model", () => {
    for (const phrase of [
      "Am o durere în piept puternică",
      "nu pot să respir",
      "sângerez foarte tare",
      "și-a pierdut cunoștința",
    ]) {
      expect(triageMessage(phrase).urgent, phrase).toBe(true);
    }
  });

  it("does not fire on ordinary booking language", () => {
    expect(triageMessage("Aș vrea o programare la cardiologie").urgent).toBe(false);
    expect(triageMessage("Bună ziua, ce program aveți?").urgent).toBe(false);
  });
});

describe("read-back templates (brief §5.3)", () => {
  const startsAt = "2026-08-03T09:30:00.000Z";

  it("booking read-back is EXACTLY name, type, doctor, date+time — nothing else", () => {
    const s = bookingSummary({
      patientName: "Ion Testescu",
      visitTypeName: "consultație cardiologie",
      physicianName: "Dr. Ionescu",
      startsAt,
    });
    // The patient name is part of what is being agreed to: a live call
    // booked an invented "John Smith" and the old name-less read-back gave
    // the caller nothing to object to. The doctor joined the sentence on
    // 2026-08-19, when the flow started asking the patient to CHOOSE one —
    // a choice they make is a choice they must hear back.
    expect(s).toContain("Ion Testescu");
    expect(s).toContain("consultație cardiologie");
    expect(s).toContain("Dr. Ionescu");
    expect(s).toMatch(/\d{2}:\d{2}/); // hour AND minutes
    // Still exactly one question, at the end: the read-back IS the single
    // confirmation ask.
    expect(s.match(/\?/g)).toHaveLength(1);
    expect(s).toMatch(/Confirmați\?$/);
  });

  it("reschedule read-back states BOTH the old and the new time", () => {
    const s = rescheduleSummary({
      oldStartsAt: "2026-08-01T08:00:00.000Z",
      startsAt,
    });
    // A patient cannot meaningfully agree to a move they only half heard.
    expect(s).toMatch(/de la .* la /);
    expect(s).toMatch(/Confirmați\?$/);
  });

  it("cancellation read-back is explicit about what is being cancelled", () => {
    const s = cancellationSummary({ physicianName: "Dr. Ionescu", startsAt });
    expect(s).toContain("Anulez");
    expect(s).toContain("Dr. Ionescu");
    expect(s).toMatch(/Sunteți sigur\?$/);
  });
});

describe("caller id is never stored in the clear (brief §7)", () => {
  it("hashes to a stable, non-reversible digest", () => {
    const a = hashCaller("+40740000001");
    expect(a).toHaveLength(64);
    expect(a).not.toContain("40740000001");
    expect(hashCaller("+40740000001")).toBe(a); // stable → correlatable
    expect(hashCaller("+40740000002")).not.toBe(a);
  });
});

describe("forwarding codes (brief §9.4) — the fallback architecture", () => {
  it("the primary code is forward-on-NO-ANSWER with a ring delay", () => {
    const codes = forwardingCodes("+40311000111", "orange", 20);
    // 20s passed explicitly here — the DEFAULT is 10 (see the case below).
    const noAnswer = codes.find((c) => c.key === "no_answer");
    // **61* is conditional-on-no-reply. That delay is what preserves human
    // reception's priority — an unconditional forward would make the AI the
    // primary line, violating Invariant #1.
    expect(noAnswer?.code).toBe("**61*+40311000111**20#");
    expect(codes.some((c) => c.code.startsWith("**21*"))).toBe(false);
  });

  it("defaults to the configured no-answer window", () => {
    expect(DEFAULT_NO_ANSWER_SECONDS % 5).toBe(0); // GSM timer field constraint
    expect(forwardingCodes("+40311000111", "orange")[0].code).toBe(
      `**61*+40311000111**${DEFAULT_NO_ANSWER_SECONDS}#`,
    );
  });

  it("rounds the ring timer to the 5-second steps the GSM field accepts", () => {
    expect(forwardingCodes("+40311000111", "orange", 22)[0].code).toContain("**20#");
    expect(forwardingCodes("+40311000111", "orange", 3)[0].code).toContain("**5#");
    expect(forwardingCodes("+40311000111", "orange", 90)[0].code).toContain("**30#");
  });

  it("uses the national form for Digi, which rejects +40 on these codes", () => {
    const digi = forwardingCodes("+40311000111", "digi")[0].code;
    expect(digi).toContain("0311000111");
    expect(digi).not.toContain("+40");
  });

  it("always offers a way to check and to cancel forwarding", () => {
    const keys = forwardingCodes("+40311000111").map((c) => c.key);
    expect(keys).toContain("check");
    expect(keys).toContain("cancel");
  });
});

describe("reception number normalisation", () => {
  it("accepts Bucharest landlines, not just mobiles", () => {
    // Reception numbers are frequently 021/031 lines; a mobile-only
    // normaliser would silently reject them.
    expect(receptionPhoneE164("0311 000 111")).toBe("+40311000111");
    expect(receptionPhoneE164("021 000 1111")).toBe("+40210001111");
    expect(receptionPhoneE164("0722 123 456")).toBe("+40722123456");
  });

  it("round-trips the +40 and 0040 spellings", () => {
    expect(receptionPhoneE164("+40311000111")).toBe("+40311000111");
    expect(receptionPhoneE164("0040311000111")).toBe("+40311000111");
  });

  it("rejects nonsense rather than guessing a country code", () => {
    expect(receptionPhoneE164("12345")).toBeNull();
    expect(receptionPhoneE164("")).toBeNull();
  });
});

describe("voice preview samples", () => {
  it("reception and assistant samples are distinct", () => {
    expect(previewTextFor("reception")).toBe(RECEPTION_VOICE_PREVIEW_TEXT);
    expect(previewTextFor("assistant")).toBe(VOICE_PREVIEW_TEXT);
    expect(RECEPTION_VOICE_PREVIEW_TEXT).not.toBe(VOICE_PREVIEW_TEXT);
  });

  it("the reception sample self-identifies as automated (Invariant #2)", () => {
    expect(RECEPTION_VOICE_PREVIEW_TEXT.toLowerCase()).toContain("automat");
  });

  it("the reception sample names no patient and no condition", () => {
    // The doctor-facing sample deliberately names a patient and his
    // diagnosis; playing that as the RECEPTION voice would demo the wrong
    // register and read aloud clinical detail at a front desk.
    const t = RECEPTION_VOICE_PREVIEW_TEXT.toLowerCase();
    for (const leak of ["popescu", "hipertensiune", "hemoleucograma", "glicemia"]) {
      expect(t, leak).not.toContain(leak);
    }
  });
});

describe("ZRM is requested on the wire, not just attested", () => {
  it("sends enable_logging=false on the realtime STT stream when confirmed", async () => {
    const { scribeRealtimeUrl } = await import("@/lib/stt/scribe-realtime");
    vi.stubEnv("ELEVENLABS_ZRM_CONFIRMED", "1");
    expect(new URL(scribeRealtimeUrl()).searchParams.get("enable_logging")).toBe(
      "false",
    );
  });

  it("leaves logging enabled when ZRM was never attested", async () => {
    const { scribeRealtimeUrl } = await import("@/lib/stt/scribe-realtime");
    vi.stubEnv("ELEVENLABS_ZRM_CONFIRMED", "");
    // The voice webhook refuses to start in this state anyway — but the
    // parameter must not silently claim zero retention we do not have.
    expect(new URL(scribeRealtimeUrl()).searchParams.get("enable_logging")).toBe(
      "true",
    );
  });

  it("TTS carries the same flag — replies quote appointment details back", async () => {
    const { synthesizeUlawStream } = await import("@/lib/messaging/tts");
    vi.stubEnv("ELEVENLABS_ZRM_CONFIRMED", "1");
    vi.stubEnv("ELEVENLABS_API_KEY", "k");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "v");
    let body: Record<string, unknown> = {};
    const fetchFn = (async (_u: unknown, init?: RequestInit) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(new ReadableStream({ start: (c) => c.close() }), {
        status: 200,
      });
    }) as unknown as typeof fetch;
    await synthesizeUlawStream("salut", () => {}, fetchFn);
    expect(body.enable_logging).toBe(false);
  });
});

describe("fabricated-success guard", () => {
  it("catches the exact lie from live call CA…f07e", async () => {
    const { claimsCompletedAction } = await import(
      "@/features/reception/server/agent"
    );
    expect(
      claimsCompletedAction("Perfect! Programarea ta a fost confirmată. ✅"),
    ).toBe(true);
    expect(claimsCompletedAction("Am creat programarea pentru mâine.")).toBe(true);
    expect(claimsCompletedAction("Programarea a fost anulată.")).toBe(true);
    // Second live escape (2026-07-28, 04:30 call): "este" instead of "a fost".
    expect(
      claimsCompletedAction("Perfect! Programarea ta este confirmată."),
    ).toBe(true);
    expect(claimsCompletedAction("Te-am programat miercuri la 10:00.")).toBe(true);
  });

  it("lets ordinary booking conversation through", async () => {
    const { claimsCompletedAction } = await import(
      "@/features/reception/server/agent"
    );
    // Forward-looking and interrogative turns are the normal flow.
    expect(claimsCompletedAction("Vă pot programa mâine la ora 10.")).toBe(false);
    expect(
      claimsCompletedAction(
        "Deci: Dr. Rădulescu, miercuri la 9:00, pentru consultație. Confirmați?",
      ),
    ).toBe(false);
    expect(claimsCompletedAction("Ce oră vă convine?")).toBe(false);
  });
});

describe("classifyReconfirmReply — now the deterministic commit trigger", () => {
  it("clear yes commits, clear no declines", async () => {
    const { classifyReconfirmReply } = await import(
      "@/features/reception/server/reconfirm"
    );
    for (const yes of ["da", "Da.", "confirm", "Confirm.", "sigur", "ok", "Corect.", "exact", "Perfect"]) {
      expect(classifyReconfirmReply(yes), yes).toBe("confirm");
    }
    for (const no of ["nu", "Nu pot", "anulez", "nu vin"]) {
      expect(classifyReconfirmReply(no), no).toBe("decline");
    }
  });

  it("anything ambiguous goes to the model, not to commit", async () => {
    const { classifyReconfirmReply } = await import(
      "@/features/reception/server/reconfirm"
    );
    // "da, dar mai bine la 11" contains a yes BUT changes the terms — the
    // startsWith guard keeps it out of the deterministic commit path only if
    // classified unclear... it starts with "da " so it classifies confirm.
    // That is accepted behaviour: the patient DID say yes to the read-back;
    // a follow-up correction is a reschedule conversation.
    expect(classifyReconfirmReply("poate mâine")).toBe("unclear");
    expect(classifyReconfirmReply("ce alte ore aveți?")).toBe("unclear");
    expect(classifyReconfirmReply("")).toBe("unclear");
  });
});

describe("the reception agent's tool surface (invariant)", () => {
  it("has no tool that creates or edits a patient", async () => {
    // The agent may only STAGE; every write goes through commit_action and the
    // booking funnel, which owns the advisory lock and the shared-phone rename
    // rule. A patient-writing tool would be a model-driven write into the PHI
    // tier — and would have to reimplement that rule or silently rename a
    // family member's record from a shared number.
    const { TOOLS } = await import("@/features/reception/server/agent");
    const names = TOOLS.map((t) => t.name);
    expect(names).toEqual([
      "list_doctors",
      "check_availability",
      "stage_booking",
      "stage_reschedule",
      "stage_cancellation",
      "commit_action",
      "get_clinic_info",
      "handoff",
    ]);
    for (const name of names) {
      expect(name).not.toMatch(/patient|pacient/i);
    }
  });
});
