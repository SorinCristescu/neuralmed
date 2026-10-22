import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import { DEMO_FUNCTION_IDS, DEMO_ONLY_FUNCTION_IDS } from "@/inngest/demo-functions";
import { assertDemoDatabase, installDemoFetchGuard, isBlockedOutbound } from "@/lib/demo/mode";

// Demo deployment safety rails (docs/plans/cabinet-demo.md §Step 1, §Step 5).

vi.mock("server-only", () => ({}));

describe("demo outbound block", () => {
  it("blocks every messaging, analytics, billing and push host", () => {
    for (const url of [
      "https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json",
      "https://api.resend.com/emails",
      "https://eu.posthog.com/capture/",
      "https://api.stripe.com/v1/customers",
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://web.push.apple.com/abc",
    ]) {
      expect(isBlockedOutbound(url), url).toBe(true);
    }
  });

  it("lets the scribe and storage through", () => {
    for (const url of [
      "https://api.elevenlabs.io/v1/speech-to-text",
      "https://api.anthropic.com/v1/messages",
      "https://abcd.supabase.co/storage/v1/object",
      "https://neuralmed-redaction.fly.dev/redact",
    ]) {
      expect(isBlockedOutbound(url), url).toBe(false);
    }
  });

  it("is not fooled by look-alike hosts", () => {
    expect(isBlockedOutbound("https://api.twilio.com.evil.example/x")).toBe(false);
    expect(isBlockedOutbound("https://evil.example/api.twilio.com")).toBe(false);
  });
});

describe("demo fetch guard", () => {
  const original = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = original;
    vi.unstubAllEnvs();
  });

  it("answers blocked hosts with 503 without calling the network", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    const spy = vi.fn(async () => new Response("real"));
    globalThis.fetch = spy as unknown as typeof fetch;
    installDemoFetchGuard();
    const res = await fetch("https://api.twilio.com/2010-04-01/Accounts/AC/Messages.json", { method: "POST" });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "demo_mode" });
    expect(spy).not.toHaveBeenCalled();
    await fetch("https://api.anthropic.com/v1/messages");
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("demo forms e-mail path (plan Pas 7)", () => {
  it("reaches Resend's send endpoint and nothing else", async () => {
    const { demoMailFetch } = await import("@/lib/demo/mode");
    expect(() => demoMailFetch("https://api.twilio.com/2010-04-01/Messages.json", {})).toThrow();
    expect(() => demoMailFetch("https://api.resend.com/domains", {})).toThrow();
  });

  it("the ordinary sender stays simulated on the demo", async () => {
    vi.stubEnv("DEMO_MODE", "1");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    const { sendViaResend } = await import("@/features/notifications/server/email");
    expect(await sendViaResend({ to: "prospect@gmail.com", subject: "x", text: "y" })).toBe(true);
    expect(spy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }, 60_000);

  it("the forms sender skips seed addresses and marks the subject", async () => {
    // Fresh modules: an earlier test installed the guard and kept real fetch.
    vi.resetModules();
    vi.stubEnv("DEMO_MODE", "1");
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const spy = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", spy);
    const { sendFormsEmailViaResend } = await import("@/features/notifications/server/email");
    expect(await sendFormsEmailViaResend({ to: "ion@example.com", subject: "Cabinet: formulare", text: "y" })).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    expect(await sendFormsEmailViaResend({ to: "prospect@gmail.com", subject: "Cabinet: formulare", text: "y" })).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(JSON.parse(String(init.body)).subject).toBe("[Demo] Cabinet: formulare");
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }, 60_000);
});

describe("demo database guard", () => {
  it("refuses to start in demo mode against the production project", () => {
    expect(() =>
      assertDemoDatabase({
        DEMO_MODE: "1",
        DATABASE_URL_TIER1: "postgresql://x@aws-0-eu.pooler.supabase.com:6543/postgres?ref=tckhftermzbfttpnyxhx",
      }),
    ).toThrow(/production/);
    expect(() =>
      assertDemoDatabase({ DEMO_MODE: "1", NEXT_PUBLIC_SUPABASE_URL: "https://tckhftermzbfttpnyxhx.supabase.co" }),
    ).toThrow(/production/);
  });

  it("allows a different project, and anything outside demo mode", () => {
    expect(() =>
      assertDemoDatabase({ DEMO_MODE: "1", NEXT_PUBLIC_SUPABASE_URL: "https://demoabcdefghijklmno.supabase.co" }),
    ).not.toThrow();
    expect(() =>
      assertDemoDatabase({ NEXT_PUBLIC_SUPABASE_URL: "https://tckhftermzbfttpnyxhx.supabase.co" }),
    ).not.toThrow();
  });
});

describe("demo background jobs", () => {
  it("registers only the scribe pipeline, the reset and the forms invitations", () => {
    expect([...DEMO_FUNCTION_IDS].sort()).toEqual(
      ["demo-reset", "generate-visit-summary", "process-visit-recording", "send-invitations", "sweep-stuck-visits"].sort(),
    );
    expect(DEMO_ONLY_FUNCTION_IDS).toEqual(["demo-reset"]);
  });

  it("never lets a messaging or billing job into the demo", () => {
    for (const id of [
      "send-reminders",
      "send-followups",
      "recall-inactive-patients",
      "generate-invoices",
      "monthly-report",
      "platform-rollup",
      "mark-no-shows",
      "classify-followup-response",
    ]) {
      expect(DEMO_FUNCTION_IDS).not.toContain(id);
    }
  });
});

describe("demo Inngest app", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("registers as its own app, never as production's", async () => {
    vi.resetModules();
    vi.stubEnv("DEMO_MODE", "1");
    expect((await import("@/inngest/client")).INNGEST_APP_ID).toBe("neuralmed-demo");
    vi.resetModules();
    vi.stubEnv("DEMO_MODE", "");
    expect((await import("@/inngest/client")).INNGEST_APP_ID).toBe("neuralmed");
  });
});

describe("demo reset keep-list", () => {
  it("keeps only tables that hold no practice data", async () => {
    const { DEMO_KEEP_TABLES } = await import("@/lib/demo/reset");
    const dir = fileURLToPath(new URL("../../db/migrations/", import.meta.url));
    const sql = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => readFileSync(dir + f, "utf8"))
      .join("\n");
    for (const table of DEMO_KEEP_TABLES) {
      const [schema, name] = table.split(".");
      const re = new RegExp(`CREATE TABLE (IF NOT EXISTS )?${schema}\\.${name}\\s*\\(([\\s\\S]*?)\\n\\);`);
      const m = re.exec(sql);
      expect(m, `${table} exists in migrations`).not.toBeNull();
      // document_template mixes system rows and cabinet rows; the reset deletes
      // the cabinet rows separately.
      if (table === "tier1.document_template") continue;
      expect(/^\s*practice_id\s/m.test(m![2]), `${table} must not be practice-scoped`).toBe(false);
    }
  });
});

describe("demo AI cap", () => {
  it("refuses above the per-cabinet and global limits", async () => {
    const { capDecision, demoCaps } = await import("@/lib/demo/caps");
    const caps = demoCaps({ DEMO_AI_DAILY_CAP: "3", DEMO_AI_GLOBAL_DAILY_CAP: "10" });
    expect(caps).toEqual({ perCabinet: 3, global: 10 });
    expect(capDecision({ cabinet: 2, global: 5 }, caps)).toEqual({ ok: true });
    expect(capDecision({ cabinet: 3, global: 5 }, caps)).toMatchObject({ ok: false });
    expect(capDecision({ cabinet: 0, global: 10 }, caps)).toMatchObject({ ok: false });
    expect(demoCaps({})).toEqual({ perCabinet: 15, global: 200 });
  }, 60_000); // loads the DB client
});

describe("demo transcription", () => {
  it("never uses the workspace webhook in the demo", async () => {
    const { sttMode } = await import("@/lib/stt/dispatch");
    expect(sttMode({ DEMO_MODE: "1", ELEVENLABS_API_KEY: "k", ELEVENLABS_STT_WEBHOOK_SECRET: "s" })).toBe("demo-sync");
    expect(sttMode({ DEMO_MODE: "1" })).toBe("unconfigured");
    expect(sttMode({ ELEVENLABS_API_KEY: "k", ELEVENLABS_STT_WEBHOOK_SECRET: "s" })).toBe("elevenlabs");
  }, 60_000); // loads the whole transcription module
});
