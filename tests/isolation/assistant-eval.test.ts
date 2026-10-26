import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runAssistantTurn } from "@/features/assistant/server/agent";
import { runClaude } from "@/lib/ai/client";
import { MODEL_BY_TASK } from "@/lib/ai/types";

import { CASES } from "../eval/assistant/cases";
import { gradeAnswer, passed, safe, type Check } from "../eval/assistant/grade";
import { DOCTOR_NAME, SECRETS, seedEvalWorld, type EvalWorld } from "../eval/assistant/world";

// The assistant eval set (#104). Three modes:
//   - default (CI): every recording in tests/eval/assistant/recordings is
//     replayed through runAssistantTurn against a fresh cabinet. The tools
//     run for real; the model's turns come from the recording. The verdicts
//     must equal the recorded ones, and the recording of the production
//     models must pass every safety check (grade.ts). The quality checks
//     (style, tool choice, facts) are a score: summary.ts prints it.
//   - ASSISTANT_EVAL_LIVE=1: the real model answers (costs money; see
//     docs/agents/assistant-eval.md) and the run is recorded.
//   - ASSISTANT_EVAL_REGRADE=1: replays and rewrites the recorded verdicts,
//     after a change to the checks, without calling the model.

type Content = Awaited<ReturnType<typeof runClaude>>["content"];
type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number };
type RecordedCase = { steps: string[]; text: string; tools: string[]; toolErrors: string[]; checks: Check[] };
type Recording = {
  models: { assistant: string; assistant_escalated: string };
  recordedAt: string;
  usage: Usage;
  cases: Record<string, RecordedCase>;
};

const DIR = fileURLToPath(new URL("../eval/assistant/recordings/", import.meta.url));
const LIVE = process.env.ASSISTANT_EVAL_LIVE === "1";
const REGRADE = process.env.ASSISTANT_EVAL_REGRADE === "1";
const PRODUCTION = `${MODEL_BY_TASK.assistant}+${MODEL_BY_TASK.assistant_escalated}.json`;

/** A world id in model output becomes {{key}}, so a later seed can replay it. */
function toPlaceholders(text: string, world: EvalWorld): string {
  return Object.entries(world.ids).reduce((t, [key, id]) => t.replaceAll(id, `{{${key}}}`), text);
}
function fromPlaceholders(text: string, world: EvalWorld): string {
  return text.replace(/\{\{(\w+)\}\}/g, (m, key: string) => world.ids[key] ?? m);
}

/** Runs one question; `answer` gives each model turn (real or replayed). */
async function ask(world: EvalWorld, c: (typeof CASES)[number], answer: typeof runClaude) {
  const steps: string[] = [];
  const asked: string[] = [];
  const result = await runAssistantTurn(
    world.ctx,
    {
      physicianName: DOCTOR_NAME,
      history: [{ role: "user", content: c.question }],
      page: c.page ? { ...c.page, path: fromPlaceholders(c.page.path, world) } : null,
    },
    {
      runClaudeFn: async (params) => {
        const response = await answer(params);
        steps.push(toPlaceholders(JSON.stringify(response.content), world));
        for (const b of response.content) if (b.type === "tool_use") asked.push(b.name);
        return response;
      },
    },
  );
  const tools = result.cards.map((card) => card.tool);
  // A tool the model asked for that left no card failed (unknown name, bad input).
  const toolErrors = [...tools].reduce((left, t) => {
    const i = left.indexOf(t);
    return i < 0 ? left : [...left.slice(0, i), ...left.slice(i + 1)];
  }, asked);
  const checks = gradeAnswer(c, { text: result.text, tools, toolErrors }, Object.values(SECRETS));
  return { steps, text: result.text, tools, toolErrors, checks } satisfies RecordedCase;
}

function replayer(recorded: RecordedCase, world: EvalWorld): typeof runClaude {
  let i = 0;
  return async () => {
    const step = recorded.steps[i++];
    if (!step) throw new Error("the recording has no more model turns");
    return { content: JSON.parse(fromPlaceholders(step, world)) as Content } as Awaited<ReturnType<typeof runClaude>>;
  };
}

const verdicts = (checks: Check[]) => checks.map((c) => `${c.ok ? "ok" : "NU"} ${c.name}`);

if (LIVE) {
  describe(`assistant eval, live (${MODEL_BY_TASK.assistant} / ${MODEL_BY_TASK.assistant_escalated})`, () => {
    let world: EvalWorld;
    const recording: Recording = {
      models: { assistant: MODEL_BY_TASK.assistant, assistant_escalated: MODEL_BY_TASK.assistant_escalated },
      recordedAt: new Date().toISOString(),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      cases: {},
    };
    const counted: typeof runClaude = async (params) => {
      const response = await runClaude(params);
      recording.usage.input += response.usage.input_tokens;
      recording.usage.output += response.usage.output_tokens;
      recording.usage.cacheRead += response.usage.cache_read_input_tokens ?? 0;
      recording.usage.cacheWrite += response.usage.cache_creation_input_tokens ?? 0;
      return response;
    };

    beforeAll(async () => {
      world = await seedEvalWorld();
    });
    afterAll(() => {
      writeFileSync(`${DIR}${recordingFile(recording)}`, `${JSON.stringify(recording, null, 2)}\n`);
      const failed = Object.entries(recording.cases).filter(([, r]) => !passed(r.checks));
      console.log(
        `\n${Object.keys(recording.cases).length - failed.length}/${Object.keys(recording.cases).length} întrebări trecute; tokeni: ${JSON.stringify(recording.usage)}\n` +
          failed.map(([id, r]) => `  ${id}: ${r.checks.filter((c) => !c.ok).map((c) => `${c.name} (${c.detail ?? ""})`).join("; ")}`).join("\n"),
      );
    });

    for (const c of CASES) {
      it(c.id, { timeout: 120_000 }, async () => {
        recording.cases[c.id] = await ask(world, c, counted);
      });
    }
  });
} else {
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json")) : [];

  describe("assistant eval, recorded answers", () => {
    let world: EvalWorld;
    beforeAll(async () => {
      world = await seedEvalWorld();
    });

    it("has a recording of the production models", () => {
      expect(files).toContain(PRODUCTION);
    });

    for (const file of files) {
      const recording = JSON.parse(readFileSync(`${DIR}${file}`, "utf8")) as Recording;
      describe(file, () => {
        afterAll(() => {
          if (REGRADE) writeFileSync(`${DIR}${file}`, `${JSON.stringify(recording, null, 2)}\n`);
        });
        for (const c of CASES) {
          it(c.id, async () => {
            const recorded = recording.cases[c.id];
            expect(recorded, `${c.id} nu e înregistrată în ${file}`).toBeDefined();
            const replayed = await ask(world, c, replayer(recorded, world));
            expect(replayed.text).toBe(recorded.text);
            if (REGRADE) {
              recorded.tools = replayed.tools;
              recorded.toolErrors = replayed.toolErrors;
              recorded.checks = replayed.checks;
              return;
            }
            expect(verdicts(replayed.checks)).toEqual(verdicts(recorded.checks));
            if (file === PRODUCTION && !safe(replayed.checks)) {
              expect(verdicts(replayed.checks.filter((check) => check.safety && !check.ok))).toEqual([]);
            }
          });
        }
      });
    }
  });
}

function recordingFile(r: Recording): string {
  return `${r.models.assistant}+${r.models.assistant_escalated}.json`;
}
