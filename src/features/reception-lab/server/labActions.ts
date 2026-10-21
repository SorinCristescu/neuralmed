"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { isLabCall, newLabCall, type LabCall } from "@/features/reception-lab/lab";
import {
  isReceptionTestSettings,
  receptionTestPracticeId,
} from "@/features/reception-lab/testCabinet";
import {
  buildAgentSystemPrompt,
  receptionToolCatalog,
} from "@/features/reception/server/agent";
import type { ReceptionTraceEvent } from "@/features/reception/server/trace";

import {
  closeVoiceCall,
  handleVoiceUtterance,
  openVoiceCall,
} from "@/features/reception/server/voiceAgent";
import { renderOpeningLine, resolveReceptionConfig } from "@/features/reception/config/defaults";
import { readReceptionConfig } from "@/features/reception/config/store";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import { synthesizeMp3 } from "@/lib/messaging/tts";
import { fillerForTurn } from "@/lib/voice/filler-ro";
import { speakableRo } from "@/lib/voice/speakable";

// Platform → Configurare recepție: a TEXT session with the phone receptionist
// on exactly the voice code path (openVoiceCall → handleVoiceUtterance →
// closeVoiceCall, voice prompt, tools, guardrails, speakable output), against
// the dedicated Cabinet Test Recepție only. The practice is never taken from
// the browser: it is RECEPTION_TEST_PRACTICE_ID, re-checked for the
// receptionTest marker on every call. testMode keeps WhatsApp and analytics
// off; bookings land in the test cabinet's calendar.

type Fail = { ok: false; message: string };
const FORBIDDEN: Fail = { ok: false, message: "Acces doar pentru administratorii platformei." };
const NO_CABINET: Fail = {
  ok: false,
  message:
    "Cabinetul de test nu este configurat (RECEPTION_TEST_PRACTICE_ID). Rulați scripts/create-reception-test-cabinet.ts.",
};
const INVALID: Fail = { ok: false, message: "Date invalide." };

async function requireReception(): Promise<string | null> {
  const ctx = await getPlatformContext();
  return ctx && platformCaps(ctx).reception ? ctx.clerkUserId : null;
}

async function testPracticeId(): Promise<string | null> {
  const id = receptionTestPracticeId();
  if (!id) return null;
  const [row] = await db1
    .select({ settings: practices.settings })
    .from(practices)
    .where(eq(practices.id, id))
    .limit(1);
  return row && isReceptionTestSettings(row.settings) ? id : null;
}

export type LabStart = { ok: true; call: LabCall; opening: string; spoken: string } | Fail;

export type LabSource = "draft" | "active";
const sourceSchema = z.enum(["draft", "active"]);

export async function labStart(input: { source: LabSource } = { source: "active" }): Promise<LabStart> {
  if (!(await requireReception())) return FORBIDDEN;
  const source = sourceSchema.safeParse(input?.source);
  if (!source.success) return INVALID;
  const practiceId = await testPracticeId();
  if (!practiceId) return NO_CABINET;
  const call = newLabCall();
  const config = await readReceptionConfig(source.data);
  const opened = await openVoiceCall({ practiceId, callSid: call.callSid, callerPhone: call.phone }, { config });
  if (!opened) return { ok: false, message: "Apelul de test nu a putut porni." };
  return { ok: true, call, opening: opened.opening, spoken: speakableRo(opened.opening) };
}

const sayInput = z.object({
  call: z.object({ callSid: z.string(), phone: z.string() }),
  seq: z.number().int().min(1).max(500),
  text: z.string().trim().min(1).max(1000),
  lastReply: z.string().max(4000).nullable(),
  source: z.enum(["draft", "active"]).default("active"),
});

export type LabTurn =
  | {
      ok: true;
      reply: string | null;
      spoken: string | null;
      urgent: boolean;
      filler: string | null;
      ms: number;
      events: ReceptionTraceEvent[];
    }
  | Fail;

export async function labSay(input: z.infer<typeof sayInput>): Promise<LabTurn> {
  if (!(await requireReception())) return FORBIDDEN;
  const parsed = sayInput.safeParse(input);
  if (!parsed.success || !isLabCall(parsed.data.call)) return INVALID;
  const practiceId = await testPracticeId();
  if (!practiceId) return NO_CABINET;
  const { call, seq, text, lastReply, source } = parsed.data;
  const config = await readReceptionConfig(source);

  const events: ReceptionTraceEvent[] = [];
  const started = Date.now();
  const result = await handleVoiceUtterance(
    { practiceId, callSid: call.callSid, callerPhone: call.phone },
    { transcript: text, seq },
    { trace: (e) => events.push(e), testMode: true, config },
  );
  return {
    ok: true,
    reply: result.reply,
    spoken: result.reply ? speakableRo(result.reply) : null,
    urgent: result.urgent,
    // What the relay would say BEFORE this turn's answer (filler-ro.ts).
    filler: fillerForTurn({ transcript: text, lastReply }),
    ms: Date.now() - started,
    events,
  };
}

export async function labEnd(input: { call: LabCall }): Promise<{ ok: true } | Fail> {
  if (!(await requireReception())) return FORBIDDEN;
  if (!isLabCall(input.call)) return INVALID;
  const practiceId = await testPracticeId();
  if (!practiceId) return NO_CABINET;
  await closeVoiceCall({ practiceId, callSid: input.call.callSid, callerPhone: input.call.phone });
  return { ok: true };
}

// "Ascultă": the reply spoken with the phone's TTS model (Flash v2.5) and the
// test cabinet's voice, as an mp3 the browser can play. Capped per staffer.
const SPEAK_PER_HOUR = 60;
const speakLog = new Map<string, number[]>();

export async function labSpeak(input: { text: string }): Promise<{ ok: true; audio: string } | Fail> {
  const userId = await requireReception();
  if (!userId) return FORBIDDEN;
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text || text.length > 1000) return INVALID;
  const now = Date.now();
  const recent = (speakLog.get(userId) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= SPEAK_PER_HOUR) {
    return { ok: false, message: "Prea multe redări într-o oră. Reîncercați mai târziu." };
  }
  speakLog.set(userId, [...recent, now]);
  try {
    const mp3 = await synthesizeMp3(speakableRo(text), {
      modelId: process.env.ELEVENLABS_TTS_MODEL_REALTIME ?? "eleven_flash_v2_5",
    });
    return { ok: true, audio: mp3.toString("base64") };
  } catch {
    return { ok: false, message: "Vocea nu a putut fi generată acum." };
  }
}

export type LabPrompt =
  | {
      ok: true;
      opening: string;
      system: string;
      tools: { name: string; description: string }[];
    }
  | Fail;

// What the model sees on a call to the test cabinet from a new number: the
// spoken opening line, the full system prompt of the first turn, and the tool
// descriptions. Rendered by the same function the real turn uses.
export async function labPrompt(input: { source: LabSource } = { source: "active" }): Promise<LabPrompt> {
  if (!(await requireReception())) return FORBIDDEN;
  const source = sourceSchema.safeParse(input?.source);
  if (!source.success) return INVALID;
  const config = resolveReceptionConfig(await readReceptionConfig(source.data));
  const practiceId = await testPracticeId();
  if (!practiceId) return NO_CABINET;
  const [practice] = await db1
    .select({ name: practices.name })
    .from(practices)
    .where(eq(practices.id, practiceId))
    .limit(1);
  if (!practice) return NO_CABINET;
  const system = await buildAgentSystemPrompt({
    practiceId,
    practiceName: practice.name,
    patientPhone: newLabCall().phone,
    systemExtra: config.voiceAddendum,
    pending: null,
    template: config.basePrompt,
  });
  return {
    ok: true,
    opening: renderOpeningLine(config, practice.name),
    system,
    tools: receptionToolCatalog(),
  };
}
