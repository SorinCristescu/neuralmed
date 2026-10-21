import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { getAssistantConfig } from "@/features/assistant/server/config";
import { tourStepText } from "@/features/assistant/server/tools.help";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { synthesizeMp3 } from "@/lib/messaging/tts";
import { speakableRo } from "@/lib/voice/speakable";
import { recordVoiceUsage } from "@/lib/voice/usage";

// Spoken answers (TASK-104). Deliberately stricter than the spec's floor:
// ANY spoken assistant answer requires the member's spoken-PHI opt-in
// (assistant_config.spoken_phi) — answers routinely reference patients, and
// gating per-content would mean classifying PHI per answer. Screen-first is
// the default posture (spec §5); the physician opted in knowingly (TASK-099
// copy carries the shared-room warning). Uses the member's configured voice.

const bodySchema = z.object({ text: z.string().min(1).max(2000) });

export async function POST(request: NextRequest) {
  const ctx = await getPracticeContext().catch(() => null);
  if (!ctx || !isPhysician(ctx)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const config = await getAssistantConfig(ctx.memberId);
  if (!config.spokenPhi) {
    return NextResponse.json({ error: "spoken answers not enabled" }, { status: 403 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }

  try {
    // Spoken form only: "09:40" → "nouă și patruzeci", phone numbers digit by
    // digit. The panel keeps displaying the original text.
    const spoken = speakableRo(parsed.data.text);
    const mp3 = await synthesizeMp3(spoken, { voiceId: config.voiceId });
    // Billed on the text actually sent, which speakableRo() has expanded.
    await recordVoiceUsage({
      practiceId: ctx.practiceId,
      kind: "tts",
      model: process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2",
      characters: spoken.length,
    });
    return new Response(new Uint8Array(mp3), {
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    console.error(
      "[assistant] tts failed:",
      err instanceof Error ? err.message : err,
    );
    return NextResponse.json({ error: "tts failed" }, { status: 502 });
  }
}

// Guided-tour narration (docs/plans/asistent-ghid-si-navigare.md, step 8):
// GET ?doc=<slug>&walk=<n>&step=<n> speaks ONE step of a docs tour. The text
// is looked up on the server from the docs (tourStepText), never sent by the
// client, so this voice can only ever read documentation: no patient data,
// hence no spoken-PHI opt-in, unlike the POST above. Each (voice, step) is
// synthesised once per server instance and billed once; the browser keeps
// the audio for a day.

const stepSchema = z.object({
  doc: z.string().regex(/^[a-z0-9-]+(\/[a-z0-9-]+)*$/),
  walk: z.coerce.number().int().min(0).max(20),
  step: z.coerce.number().int().min(0).max(50),
});

const STEP_AUDIO_CAP = 200;
const stepAudio = new Map<string, Uint8Array<ArrayBuffer>>();

function remember(key: string, mp3: Uint8Array<ArrayBuffer>) {
  stepAudio.set(key, mp3);
  if (stepAudio.size > STEP_AUDIO_CAP) stepAudio.delete(stepAudio.keys().next().value as string);
}

export async function GET(request: NextRequest) {
  const ctx = await getPracticeContext().catch(() => null);
  if (!ctx || !isPhysician(ctx)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const parsed = stepSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid step" }, { status: 400 });
  }
  const { doc, walk, step } = parsed.data;
  const text = await tourStepText(ctx, { slug: doc, index: walk, step });
  if (!text) return NextResponse.json({ error: "not found" }, { status: 404 });

  const config = await getAssistantConfig(ctx.memberId);
  const spoken = speakableRo(text);
  const key = `${config.voiceId ?? ""}|${spoken}`;
  const headers = { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" };
  const cached = stepAudio.get(key);
  if (cached) return new Response(cached, { headers });

  try {
    const mp3 = new Uint8Array(await synthesizeMp3(spoken, { voiceId: config.voiceId }));
    await recordVoiceUsage({
      practiceId: ctx.practiceId,
      kind: "tts",
      model: process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2",
      characters: spoken.length,
    });
    remember(key, mp3);
    return new Response(mp3, { headers });
  } catch (err) {
    console.error("[assistant] tour tts failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "tts failed" }, { status: 502 });
  }
}
