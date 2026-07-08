import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import {
  nameSentence,
  sanitizeName,
} from "@/components/features/landing/voice-lines";

// Live ElevenLabs TTS for the ONE dynamic landing line — the visitor's typed
// name in the closing section ("…îmi spui <name>."). The fixed lines are
// pre-generated (scripts/generate-voice.ts); this endpoint exists only for the
// name.
//
// It accepts a NAME, never free-form text: the sentence is built server-side so
// the endpoint can't be abused to synthesize (and bill) arbitrary speech. The
// name is sanitized to letters/spaces/hyphens and length-capped. A bounded
// in-memory cache means each distinct name costs one ElevenLabs call ever
// (per warm instance), and a small fixed-window per-IP limit blunts hammering.
// When the feature isn't configured it returns 204 — the client treats that as
// "no audio", so the page still works without keys.

export const runtime = "nodejs";

const bodySchema = z.object({ name: z.string().min(1).max(48) });

const API_KEY = process.env.ELEVENLABS_API_KEY;
const VOICE_ID = process.env.ELEVENLABS_VOICE_ID;
const MODEL = process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2";

// name (lowercased) → mp3 bytes. Bounded so a long-lived instance can't grow
// without limit; oldest insertion is evicted first (Map preserves order).
const cache = new Map<string, Buffer>();
const CACHE_MAX = 200;

// Fixed-window limiter: ip → { count, resetAt }.
const hits = new Map<string, { n: number; resetAt: number }>();
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;

function rateLimited(ip: string, now: number): boolean {
  const rec = hits.get(ip);
  if (!rec || now > rec.resetAt) {
    hits.set(ip, { n: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  rec.n += 1;
  return rec.n > MAX_PER_WINDOW;
}

function audioResponse(buf: Buffer): NextResponse {
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "content-type": "audio/mpeg",
      "cache-control": "public, max-age=86400",
    },
  });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  // Not configured → behave as "no audio", not an error page.
  if (!API_KEY || !VOICE_ID) {
    return new NextResponse(null, { status: 204 });
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (rateLimited(ip, Date.now())) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const name = sanitizeName(parsed.data.name);
  if (name.length < 2) {
    return NextResponse.json({ error: "invalid_name" }, { status: 422 });
  }

  const key = name.toLowerCase();
  const cached = cache.get(key);
  if (cached) return audioResponse(cached);

  let audio: Buffer;
  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: {
          "xi-api-key": API_KEY,
          "content-type": "application/json",
          accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: nameSentence(name),
          model_id: MODEL,
          voice_settings: { stability: 0.5, similarity_boost: 0.75 },
        }),
      },
    );
    if (!res.ok) {
      return NextResponse.json({ error: "tts_failed" }, { status: 502 });
    }
    audio = Buffer.from(await res.arrayBuffer());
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
