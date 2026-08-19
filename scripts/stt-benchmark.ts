// STT benchmark on Romanian medical audio (TASK-029, PRD § Open Questions Q1).
//
//   npx tsx --env-file=.env.local scripts/stt-benchmark.ts <audio-file> <reference.txt> \
//     --label "sample 1" [--vocab <file>] [--models scribe_v2,scribe_v1]
//
// Runs the audio through a matrix of ElevenLabs Scribe configurations (each model with
// and without the custom vocabulary), computes WER against the hand-corrected
// reference, and appends a metrics block to docs/decisions/stt-benchmark.md.
//
// PHI SAFETY: the reference transcript and hypotheses may contain patient
// speech. Raw transcripts are written ONLY to .stt-benchmark/ (gitignored);
// the committed decision doc receives metrics, never text.

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname } from "node:path";

import { CARDIOLOGY_KEYTERMS_RO } from "../src/lib/stt/keyterms-ro";

import { termRecall, tokenize, wer } from "./stt-metrics";

const DECISION_DOC = "docs/decisions/stt-benchmark.md";
const TRANSCRIPTS_DIR = ".stt-benchmark";

const MIME: Record<string, string> = {
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".webm": "audio/webm",
  ".flac": "audio/flac",
};

// ---------- CLI ----------

const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith("--"));
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--")
    ? args[i + 1]
    : undefined;
};

const [audioPath, referencePath] = positional;
const label = flag("label");
if (!audioPath || !referencePath || !label) {
  console.error(
    "Usage: npx tsx --env-file=.env.local scripts/stt-benchmark.ts <audio> <reference.txt> --label <name> [--vocab file] [--models scribe_v2,scribe_v1]",
  );
  if (audioPath && referencePath && !label) {
    console.error(
      "--label is required: it is committed to the decision doc, so pick a neutral name (never the audio filename — it may identify a patient).",
    );
  }
  process.exit(1);
}

const apiKeyRaw = process.env.ELEVENLABS_API_KEY;
if (!apiKeyRaw) {
  console.error("ELEVENLABS_API_KEY is not set (add it to .env.local).");
  process.exit(1);
}
// Bound at module scope: control-flow narrowing does not reach into the
// transcribe() closure below.
const apiKey: string = apiKeyRaw;

// Defaults to the same list the live pipeline sends, so "with keyterms" here
// measures production behaviour. --vocab <file> overrides it for experiments
// (one term per line, # comments ignored).
const vocabPath = flag("vocab");
const models = (flag("models") ?? "scribe_v2,scribe_v1").split(",").map((m) => m.trim());

const audio = readFileSync(audioPath);
const contentType = MIME[extname(audioPath).toLowerCase()] ?? "application/octet-stream";
const reference = readFileSync(referencePath, "utf8");
const vocab = vocabPath
  ? readFileSync(vocabPath, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
  : CARDIOLOGY_KEYTERMS_RO;

// ---------- ElevenLabs Scribe ----------

type RunResult = {
  config: string;
  ok: boolean;
  error?: string;
  transcript?: string;
  latencyMs?: number;
  wer?: number;
  werNoDiacritics?: number;
  terms?: { total: number; hit: number; missed: string[] };
};

async function transcribe(model: string, withVocab: boolean): Promise<RunResult> {
  const config = `${model} / ro${withVocab ? " + keyterms" : ""}`;

  const form = new FormData();
  form.set("model_id", model);
  form.set("language_code", "ro");
  form.set("timestamps_granularity", "none");
  form.set("diarize", "false");
  form.set("file", new Blob([new Uint8Array(audio)], { type: contentType }), "audio");
  if (withVocab) {
    // Keyterm prompting replaces Deepgram's keywords/keyterm split. If the
    // API rejects the combination the error is recorded in the report —
    // that rejection is itself a benchmark finding.
    form.set("keyterms", JSON.stringify(vocab));
  }

  const started = Date.now();
  try {
    const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
      method: "POST",
      headers: { "xi-api-key": apiKey },
      body: form,
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const body = await res.text();
      return { config, ok: false, error: `HTTP ${res.status}: ${body.slice(0, 300)}` };
    }
    const json = (await res.json()) as { text?: string };
    const transcript = json.text ?? "";
    if (!transcript) return { config, ok: false, error: "empty transcript" };

    return {
      config,
      ok: true,
      transcript,
      latencyMs,
      wer: wer(tokenize(reference, false), tokenize(transcript, false)),
      werNoDiacritics: wer(tokenize(reference, true), tokenize(transcript, true)),
      terms: termRecall(reference, transcript, vocab),
    };
  } catch (err) {
    return { config, ok: false, error: String(err) };
  }
}

// ---------- Run matrix + report ----------

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

const results: RunResult[] = [];
for (const model of models) {
  for (const withVocab of [false, true]) {
    process.stdout.write(`running ${model} / ro${withVocab ? " + vocab" : ""} ... `);
    const r = await transcribe(model, withVocab);
    results.push(r);
    console.log(
      r.ok
        ? `WER ${pct(r.wer!)} (no-diacritics ${pct(r.werNoDiacritics!)}), terms ${r.terms!.hit}/${r.terms!.total}, ${r.latencyMs} ms`
        : `ERROR ${r.error}`,
    );
  }
}

mkdirSync(TRANSCRIPTS_DIR, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
for (const r of results) {
  if (r.transcript) {
    const safe = r.config.replace(/[^a-z0-9-]+/gi, "_");
    writeFileSync(`${TRANSCRIPTS_DIR}/${stamp}-${safe}.txt`, r.transcript);
  }
}

const rows = results
  .map((r) =>
    r.ok
      ? `| ${r.config} | ${pct(r.wer!)} | ${pct(r.werNoDiacritics!)} | ${r.terms!.hit}/${r.terms!.total} | ${r.latencyMs} ms |`
      : `| ${r.config} | — | — | — | ERROR: ${r.error} |`,
  )
  .join("\n");

const missedTerms = results
  .filter((r) => r.ok && r.terms!.missed.length > 0)
  .map((r) => `- **${r.config}** missed: ${r.terms!.missed.join(", ")}`)
  .join("\n");

const block = `
## Run — ${new Date().toISOString().slice(0, 10)} — ${label}

Reference length: ${tokenize(reference, false).length} words · vocab: ${vocab.length} terms

| Config | WER | WER (diacritic-folded) | Medical terms hit | Latency |
|---|---|---|---|---|
${rows}

${missedTerms ? `Missed medical terms (present in reference, absent in hypothesis):\n${missedTerms}` : "All reference medical terms were recognized in every successful config."}

Raw transcripts: \`${TRANSCRIPTS_DIR}/${stamp}-*.txt\` (local only, gitignored — may contain PHI).
`;

appendFileSync(DECISION_DOC, block);
console.log(`\nMetrics appended to ${DECISION_DOC}; transcripts in ${TRANSCRIPTS_DIR}/ (gitignored).`);
