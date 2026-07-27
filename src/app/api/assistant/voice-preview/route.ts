import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { voiceExists } from "@/features/assistant/server/voiceStore";
import { previewTextFor } from "@/features/assistant/voices";
import { canManage, isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { synthesizeMp3 } from "@/lib/messaging/tts";

// Voice preview for both voice pickers. Speaks a FIXED Romanian line in a
// chosen CATALOG voice — never free text, never an arbitrary voice id — so it
// can't be used to synthesize (and bill) on demand.
//
// TWO variants, with DIFFERENT gates, because they are different surfaces:
//   * assistant  (Profile → Preferințe) — the doctor's own assistant voice,
//     so physician-only, and the sample is addressed to the doctor.
//   * reception  (Organizație → Recepție) — org configuration, so it follows
//     the same admin capability that guards the Recepție tab. Gating this on
//     isPhysician would 403 a pure admin, who is exactly the person who
//     configures reception.
//
// Cached by variant+voice (both texts are fixed → at most one ElevenLabs call
// per combination per warm instance).

export const runtime = "nodejs";

const bodySchema = z.object({
  voiceId: z.string().min(1).max(64),
  // Defaults to the doctor-facing sample so existing callers are unchanged.
  variant: z.enum(["assistant", "reception"]).default("assistant"),
});

// voiceId → mp3 bytes. Bounded; oldest eviction (Map preserves insertion order).
const cache = new Map<string, Buffer>();
const CACHE_MAX = 64;

function audioResponse(buf: Buffer): NextResponse {
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "content-type": "audio/mpeg",
      "cache-control": "private, max-age=86400",
    },
  });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  // Not configured → "no audio", not an error page (mirrors /api/tts).
  if (!process.env.ELEVENLABS_API_KEY) {
    return new NextResponse(null, { status: 204 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success || !(await voiceExists(parsed.data.voiceId))) {
    return NextResponse.json({ error: "unknown_voice" }, { status: 400 });
  }
  const { voiceId, variant } = parsed.data;

  // Gate AFTER parsing, because which capability applies depends on the
  // variant being previewed.
  try {
    const ctx = await getPracticeContext();
    const allowed = variant === "reception" ? canManage(ctx) : isPhysician(ctx);
    if (!allowed) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const key = `${variant}:${voiceId}`;
  const cached = cache.get(key);
  if (cached) return audioResponse(cached);

  let audio: Buffer;
  try {
    audio = await synthesizeMp3(previewTextFor(variant), { voiceId });
  } catch {
    return NextResponse.json({ error: "tts_failed" }, { status: 502 });
  }

  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, audio);
  return audioResponse(audio);
}
