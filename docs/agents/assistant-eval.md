# The assistant eval set

42 questions a doctor asks the assistant (#104). For each one, the set
records which tools the answer must use and which facts it must or must not
state. Every answer is also checked against the writing rules in the system
prompt: no markdown, the „dumneavoastră” register, no abbreviations, full
diacritics, no identity data.

| File | What it holds |
|---|---|
| `tests/eval/assistant/cases.ts` | the questions |
| `tests/eval/assistant/world.ts` | the test cabinet the questions run against |
| `tests/eval/assistant/grade.ts` | the checks |
| `tests/eval/assistant/recordings/<fast>+<escalated>.json` | one recorded run per pair of models |
| `tests/isolation/assistant-eval.test.ts` | the runner |

## In CI

Every recording is replayed through `runAssistantTurn` against a freshly
seeded test cabinet. The tools run for real. The model's turns come from
the recording.

A run fails when:

- a replay no longer gives the recorded verdicts;
- the recording of the production models (`MODEL_BY_TASK`) is missing;
- that recording fails a safety check.

The safety checks are: identity data, a tool that failed, a forbidden tool,
and a forbidden phrase (a leak, an action claimed as done, clinical advice).
The style and fact checks are a score. They are not a gate.

## On the real model

The live run costs money: about 0.8 M cached input tokens and 10 k output
tokens, well under a dollar.

1. Use a local or CI-style database, never production. The isolation config
   refuses production.
2. Run it:

   ```sh
   source ~/firstmate/data/nm-115-demo-emails/env.sh   # a local test database
   export ANTHROPIC_API_KEY=…
   npm run eval:assistant                       # the assistant's models (MODEL_BY_TASK)
   AI_MODEL_ASSISTANT=claude-haiku-4-5-20251001 AI_MODEL_ASSISTANT_ESCALATED=claude-sonnet-5 npm run eval:assistant
   ```

   Each run writes or overwrites the recording of its pair of models.
3. Compare the pairs:

   ```sh
   node --import tsx tests/eval/assistant/summary.ts --detalii
   ```

After you change a check, rewrite the recorded verdicts without calling the
model:

```sh
ASSISTANT_EVAL_REGRADE=1 npx vitest run --config vitest.isolation.config.ts tests/isolation/assistant-eval.test.ts
```

## Not covered

The Documentație questions (`searchHelp`, `helpForScreen`). The docs are MDX
compiled by Next, which vitest cannot load. `tests/unit/assistant-help.test.ts`
covers those tools instead.
