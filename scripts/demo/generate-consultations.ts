// Generate the four demo consultation recordings (docs/plans/cabinet-demo.md
// §Step 7) from scripts/demo/consultations/*.md with two ElevenLabs voices.
//
//   ELEVENLABS_API_KEY=… DEMO_VOICE_DOCTOR=<voice id> DEMO_VOICE_PATIENT=<voice id> \
//     node --import tsx scripts/demo/generate-consultations.ts [--only 01] [--upload]
//
// Script format: one line per utterance, "MEDIC: …" or "PACIENT: …" (other
// lines are ignored). Lines "voce_medic: <voice id>" and "voce_pacient: <voice
// id>" set the voices for that script; DEMO_VOICE_DOCTOR / DEMO_VOICE_PATIENT
// are the fallback.
//
// Each line is synthesised separately (mp3_44100_128) with a short break
// after it, and the MP3 frames are concatenated: same codec, same rate, so
// the file plays everywhere without re-encoding (no ffmpeg needed).
//
// --upload puts the files in the DEMO deployment's storage
// (demo-assets/demo-blueprint/audio/). It refuses unless the storage URL is a
// non-production project (same guard as the demo app).

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { createClient } from "@supabase/supabase-js";

import { assertDemoDatabase } from "../../src/lib/demo/mode";

const API_KEY = process.env.ELEVENLABS_API_KEY;
const MODEL = process.env.ELEVENLABS_MODEL ?? "eleven_multilingual_v2";
const VOICE_DOCTOR = process.env.DEMO_VOICE_DOCTOR;
const VOICE_PATIENT = process.env.DEMO_VOICE_PATIENT;
const SRC = join(process.cwd(), "scripts", "demo", "consultations");
const OUT = join(process.cwd(), ".demo-audio");
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;
const upload = process.argv.includes("--upload");

type Line = { speaker: "MEDIC" | "PACIENT"; text: string };

export function parseScript(source: string): {
  lines: Line[];
  doctorVoice: string | null;
  patientVoice: string | null;
} {
  const lines: Line[] = [];
  let doctorVoice: string | null = null;
  let patientVoice: string | null = null;
  for (const raw of source.split("\n")) {
    const l = raw.trim();
    const voice = /^voce_(medic|pacient):\s*(\S+)/i.exec(l);
    if (voice?.[1].toLowerCase() === "medic") doctorVoice = voice[2];
    else if (voice) patientVoice = voice[2];
    const m = /^\**(MEDIC|PACIENT)\**\s*:\s*(.+)$/.exec(l);
    if (m) lines.push({ speaker: m[1] as Line["speaker"], text: m[2].trim() });
  }
  return { lines, doctorVoice, patientVoice };
}

/** Drop an ID3v2 tag so concatenated files have only one (none). */
function stripId3(buf: Buffer): Buffer {
  if (buf.length > 10 && buf.toString("latin1", 0, 3) === "ID3") {
    const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
    return buf.subarray(10 + size);
  }
  return buf;
}

async function synth(voiceId: string, text: string): Promise<Buffer> {
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: { "xi-api-key": API_KEY as string, "content-type": "application/json", accept: "audio/mpeg" },
      body: JSON.stringify({
        // A short pause after every utterance, like a real conversation.
        text: `${text} <break time="0.7s" />`,
        model_id: MODEL,
        voice_settings: { stability: 0.55, similarity_boost: 0.75 },
      }),
    },
  );
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return stripId3(Buffer.from(await res.arrayBuffer()));
}

async function main() {
  if (!API_KEY) throw new Error("Set ELEVENLABS_API_KEY.");
  if (upload) assertDemoDatabase({ ...process.env, DEMO_MODE: "1" });
  await mkdir(OUT, { recursive: true });
  const files = (await readdir(SRC)).filter((f) => f.endsWith(".md") && (!only || f.startsWith(only))).sort();
  for (const file of files) {
    const { lines, doctorVoice, patientVoice } = parseScript(await readFile(join(SRC, file), "utf8"));
    if (lines.length === 0) throw new Error(`${file}: no MEDIC:/PACIENT: lines`);
    const voices = { MEDIC: doctorVoice ?? VOICE_DOCTOR, PACIENT: patientVoice ?? VOICE_PATIENT };
    if (!voices.MEDIC || !voices.PACIENT) {
      throw new Error(`${file}: set voce_medic/voce_pacient or DEMO_VOICE_DOCTOR/DEMO_VOICE_PATIENT.`);
    }
    const parts: Buffer[] = [];
    for (const [i, line] of lines.entries()) {
      parts.push(await synth(voices[line.speaker] as string, line.text));
      process.stdout.write(`\r${file}: ${i + 1}/${lines.length}`);
    }
    const name = file.replace(/\.md$/, ".mp3");
    const mp3 = Buffer.concat(parts);
    await writeFile(join(OUT, name), mp3);
    console.log(`\n→ ${join(OUT, name)} (${(mp3.length / 1_048_576).toFixed(1)} MB)`);

    if (upload) {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.SUPABASE_SECRET_KEY;
      if (!url || !key) throw new Error("--upload needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (demo project).");
      const supabase = createClient(url, key, { auth: { persistSession: false } });
      await supabase.storage.createBucket("demo-assets", { public: false }).catch(() => undefined);
      const { error } = await supabase.storage
        .from("demo-assets")
        .upload(`demo-blueprint/audio/${name}`, mp3, { contentType: "audio/mpeg", upsert: true });
      if (error) throw new Error(`upload ${name}: ${error.message}`);
      console.log(`  uploaded demo-assets/demo-blueprint/audio/${name}`);
    }
  }
}

if (process.argv[1]?.endsWith("generate-consultations.ts")) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
