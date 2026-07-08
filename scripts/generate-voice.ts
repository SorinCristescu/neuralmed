import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { CLIP_SCRIPT } from "../src/components/features/landing/voice-lines";

// Pre-generate Ava's fixed landing lines into committed mp3s.
//
//   npm run gen:voice            # generate missing clips
//   npm run gen:voice -- --force # regenerate all (after copy/voice changes)
//
// Reads ELEVENLABS_API_KEY / ELEVENLABS_VOICE_ID / ELEVENLABS_MODEL from the
// environment (the npm script loads .env.local via node --env-file). The live
// typed-name line is NOT generated here — it is synthesized at runtime by
// /api/tts.

const API_KEY = process.env.ELEVENLABS_API_KEY;
const VOICE_ID = process.env.ELEVENLABS_VOICE_ID;
const MODEL = process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2";
const OUT_DIR = join(process.cwd(), "public", "assets", "audio");
const force = process.argv.includes("--force");

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function synth(text: string): Promise<Buffer> {
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: {
        "xi-api-key": API_KEY as string,
        "content-type": "application/json",
        accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: MODEL,
        voice_settings: { stability: 0.5, similarity_boost: 0.75 },
      }),
    },
  );
  if (!res.ok) {
    throw new Error(`ElevenLabs ${res.status}: ${await res.text()}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  if (!API_KEY || !VOICE_ID) {
    console.error(
      "Missing ELEVENLABS_API_KEY or ELEVENLABS_VOICE_ID in the environment.\n" +
        "Set them in .env.local (the npm run gen:voice script loads it).",
    );
    process.exit(1);
  }

  await mkdir(OUT_DIR, { recursive: true });
  const ids = Object.keys(CLIP_SCRIPT);
  console.log(`Generating ${ids.length} clips (model ${MODEL}) → ${OUT_DIR}`);

  for (const id of ids) {
    const file = join(OUT_DIR, `${id}.mp3`);
    if (!force && (await exists(file))) {
      console.log(`· skip ${id} (exists)`);
      continue;
    }
    process.stdout.write(`· ${id} … `);
    const buf = await synth(CLIP_SCRIPT[id]);
    await writeFile(file, buf);
    console.log(`${(buf.length / 1024).toFixed(0)} KB`);
  }

  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
