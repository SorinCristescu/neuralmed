import "server-only";

import { z } from "zod";

import { codePointSpanToUtf16, type RedactionSpan } from "./spans";

// Redaction gate layer 2/3 — spaCy `ro_core_news_lg` PERSON entities via
// the FastAPI sidecar (services/redaction/, TASK-036). FAIL CLOSED: any
// error here throws — the gate (TASK-037) treats "cannot run NER" as
// "tier2 text may not reach any LLM", never as "skip the layer".

const responseSchema = z.object({
  entities: z.array(
    z.object({
      start: z.number().int().min(0),
      end: z.number().int().min(0),
      label: z.string(),
    }),
  ),
});

const TIMEOUT_MS = 10_000;

export async function findPersonSpans(text: string): Promise<RedactionSpan[]> {
  const url = process.env.REDACTION_SERVICE_URL;
  const token = process.env.REDACTION_SERVICE_TOKEN;
  if (!url || !token) {
    throw new Error(
      "REDACTION_SERVICE_URL / REDACTION_SERVICE_TOKEN are not set — the NER layer is mandatory (fail closed).",
    );
  }

  const res = await fetch(`${url.replace(/\/$/, "")}/ner`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    // Never echo body content — the request carried PHI.
    throw new Error(`redaction service: HTTP ${res.status}`);
  }

  const parsed = responseSchema.safeParse(await res.json());
  if (!parsed.success) {
    throw new Error("redaction service: malformed response");
  }

  // spaCy offsets count Unicode code points; JS strings index UTF-16 code
  // units — convert, or every span after an emoji is shifted (PII leak).
  const spans: RedactionSpan[] = [];
  for (const e of parsed.data.entities) {
    if (e.label !== "PERSON" || e.end <= e.start) continue;
    const converted = codePointSpanToUtf16(text, e);
    if (converted && converted.end <= text.length) {
      spans.push({ ...converted, kind: "person" });
    }
  }
  return spans;
}
