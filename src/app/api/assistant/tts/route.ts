import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { getAssistantConfig } from "@/features/assistant/server/config";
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
