# Automatizări: step-by-step implementation plan (n8n-style workflows on Inngest)

> **Stare (2 noiembrie 2026):** livrat — `1b3097a` (faza A: motorul, sursele de date, editorul, rulările, cron), până la `941b8eb`; documentația în `c44bedf`.

> Build one step at a time, in order. Each step ends green
> (tsc, lint, unit tests) and has a "Done when". There is a check-in with you
> at the end of each phase.

## Context

The platform team wants to automate sales and cold outreach, the client
lifecycle, marketing and newsletter, and internal operations and reports:

- triggers: events, cron, webhooks;
- platform tables as data nodes with filters;
- customizable AI agent nodes;
- connectors: e-mail, Google Drive and Sheets, Slack, WhatsApp, HTTP.

All of it composed **by drag and drop on a canvas**, like n8n.

**Decisions:**
- **Engine:** our own, with workflows stored as JSON and run by Inngest.
- **Users:** platform staff only; super-admin edits.
- **Data:** platform data only. Patient data (tier2) is unreachable by
  construction.
- **AI agents:** use explicitly chosen tools and never send anything
  themselves.
- **Approvals:** an optional approval node.
- **Volume:** small (tens of workflows, thousands of runs a month), designed
  to scale by adding nodes and batching.

**Principles:**
- **One generic runner, many nodes.** A new capability = one new node file.
- **Workflows are data, nodes are code.** No SQL or JavaScript typed by
  users; filters are structured, expressions are path lookups plus a
  function whitelist.
- **Published versions are immutable.** Every run points at the version that
  ran.
- **Test runs never send anything external.** Every run shows each node's
  input, output and error.
- **Never runs in the demo deployment.**

**Reused:**
- Inngest (`src/inngest/client.ts`, `src/app/api/inngest/route.ts`);
- `runClaude` (`src/lib/ai/client.ts`) and the assistant tool loop
  (`src/features/assistant/server/agent.ts`);
- the senders: `sendViaResend` (`src/features/notifications/server/email.ts`),
  `notifyPlatformStaff` (`src/features/platform/server/staffNotify.ts`),
  `sendTwilioWhatsApp` (`src/features/reception/server/messages.ts`);
- placeholder style from `src/features/documents/render.ts`;
- Twilio HMAC check (`src/lib/messaging/twilio.ts`);
- platform guards (`src/lib/auth/platform-context.ts`,
  `platform-capabilities.ts`);
- the Campanii page and actions pattern;
- opt-outs (`prospect_opt_outs`, `newsletters.unsubscribed_at`).

**New dependencies:** `@xyflow/react` (canvas), `cron-parser`.

---

## Phase A: Foundation (engine, data, minimal editor)

### Step 1: Capability, sidebar link and an empty page
- Add `workflows` to `PlatformCaps` in
  `src/lib/auth/platform-capabilities.ts` (super-admin only).
- Add the link `{ href: "/platform/automations", label: "Automatizări",
  icon: Workflow, show: c => c.workflows }` in `PlatformSidebarNav.tsx`.
- Add `src/app/(platform)/platform/automations/page.tsx`, guarded by
  `requirePlatformCap("workflows")`, with the tabs Workflow-uri, Rulări,
  Aprobări and Conexiuni, all empty for now.
- **Test:** caps matrix (only super-admin has `workflows`).
- **Done when:** a super-admin sees the empty page and other staff get a 404.

### Step 2: Migration `00NN_workflows.sql` and the Drizzle schema
- Take the next free number at build time; 0086 is taken on the demo branch.
- Tables, all in tier1, guarded in code:
  - `workflows`: name, description, `status` (draft/active/paused),
    `draft_graph` jsonb, `active_version_id`, created/updated by and at.
  - `workflow_versions`: workflow_id, version number, `graph` jsonb,
    created_by, created_at. Append-only (revoke UPDATE and DELETE).
  - `workflow_triggers`: workflow_id, version_id, `kind`
    (manual/schedule/event/webhook), `config` jsonb, `next_run_at`,
    `webhook_token_hash`, enabled.
  - `workflow_runs`: workflow_id, version_id, `mode` (live/test),
    `trigger_kind`, `trigger_data` jsonb, `status`
    (queued/running/waiting/succeeded/failed/cancelled), started/finished,
    error.
  - `workflow_run_steps`: run_id, node_id, status, attempt, `input` and
    `output` jsonb (capped, with an item count), error, started/finished.
- Add `audit.platform_log` (actor, action, resource_type, resource_id, at).
  It is insert-only through `audit_writer`, plus a `logPlatformAction()`
  helper next to `src/lib/db/audit/log.ts`.
- Add the matching tables to `src/lib/db/tier1/schema.ts`.
- **Done when:** the migration applies locally and the schema typechecks.

### Step 3: Core types and graph validation (pure)
- `src/features/workflows/types.ts` defines:
  - `WorkflowGraph { nodes: [{id, type, name, params, position, onError}],
    edges: [{from, fromPort, to, toPort}] }`;
  - `Item = Record<string, unknown>`;
  - `NodeResult = Record<port, Item[]>`.
- `src/features/workflows/graph.ts` provides `validateGraph()`:
  - exactly one trigger;
  - no cycles;
  - ports exist;
  - names are unique;
  - required params are present.
  It also provides `executionOrder()` (topological, from the trigger).
- **Test:** valid and invalid graphs, branching order.
- **Done when:** the graph tests are green.

### Step 4: The expression engine (pure)
- `src/features/workflows/expr.ts`: `{{ ... }}` inside any string param.
- **Supported:**
  - `$json.a.b` (the current item), `$node["Name"].json.x`;
  - `$trigger`, `$now`, `$run.id`;
  - literals;
  - the whitelisted functions `upper`, `lower`, `trim`, `default`, `join`,
    `length`, `date(fmt)`, `addDays`.
- It is a tokenizer plus a resolver: no `eval`, no `Function`, no property
  access outside plain data (`__proto__` and `constructor` are refused).
- **Test:** paths, functions, missing values, injection attempts.
- **Done when:** the expression tests are green.

### Step 5: The node registry
- `src/features/workflows/registry.ts` provides `defineNode({ type, label,
  category, description, params (zod + UI hints), inputs, outputs,
  sideEffect: "none" | "internal" | "external", credential?, execute(ctx,
  items, params) })`.
- `ctx` carries:
  - `mode` (live/test);
  - `runId`, `workflowId`;
  - an `expr` resolver bound to the run's data;
  - `log`;
  - a `send` gate. In test mode, external nodes return `simulated: true`
    and call no sender.
- `src/features/workflows/nodes/index.ts` lists every node type. A unit test
  checks that every node has a schema, a label and a category, and that its
  ports match.
- **Done when:** the registry test is green.

### Step 6: Data-source registry and the "Caută în baza de date" node
- In `src/features/workflows/sources/*.ts`, each source declares its table,
  its columns (type, operators allowed, `personal: boolean`) and its default
  sort. The sources:

  | Source | Tables |
  |---|---|
  | Clienți | `practices`, plus a member count |
  | Membri | `members` |
  | Utilizatori | `user_accounts`, without `patient_ref` |
  | Newsletter | `newsletters` |
  | Cereri demo | `demo_bookings` |
  | Listă cold | `cabinet_targets` |
  | Activitate campanii | `campaign_activities` |
  | Evenimente facturare | `billing_events` |
  | Activitate zilnică | `platform_daily_stats` |
  | Echipa | `platform_staff` |

- Add a **denylist** (`invoices`, `appointments`, `intake_tokens`,
  `platform_push_subscriptions`, anything in tier2). A test fails if any
  source maps to one of them.
- `buildQuery(source, filters, sort, limit)` turns a structured filter tree
  (AND/OR groups of `{column, op, value}`) into Drizzle conditions. Columns
  and operators come from the whitelist only, and values may be expressions.
- **Node `db.select`:** source, filters, sort, limit (≤ 5,000); outputs one
  item per row.
- **Test:** the query builder for each operator, rejected unknown columns,
  the denylist.
- **Done when:** the builder tests are green.

### Step 7: Logic and basic action nodes
- **Logic:**
  - `filter` (the same condition builder, applied to items);
  - `if` (ports `adevărat` / `fals`);
  - `switch` (N ports);
  - `set` (map or rename fields with expressions);
  - `merge` (append, or join by key);
  - `dedupe`, `sort-limit`.
- **Actions:**
  - `notify-staff` (`notifyPlatformStaff`);
  - `email` (Resend, **internal recipients only** for now: staff e-mails).
- **Test:** `execute` for each node with fakes; in test mode, `email` never
  calls the sender.
- **Done when:** the node tests are green.

### Step 8: The engine, `run-workflow` on Inngest
- `src/features/workflows/engine.ts`, `runGraph(run, version, deps)`:
  1. walk `executionOrder`;
  2. feed each node the items from its incoming edges;
  3. resolve expressions per item;
  4. persist each step to `workflow_run_steps`;
  5. apply `onError` (stop, continue, or the error port).

  It is pure enough to unit-test with a fake `step`.
- `src/inngest/run-workflow.ts`:
  - triggered by event `workflow/run.requested {runId}` (IDs only);
  - each node runs in `step.run("node:<id>")`. Only a reference is kept in
    step state; outputs live in the database, which avoids Inngest's
    payload limits;
  - concurrency keyed by `workflowId`;
  - `onFailure` marks the run failed.
- `startRun(workflowId, mode, triggerData)` inserts the run and sends the
  event.
- Register the function in `src/app/api/inngest/route.ts`. `isDemo()` makes
  it a no-op, and it stays out of the demo function list.
- **Test:** engine runs with a fake step (branching, errors, and the test
  mode simulating sends).
- **Done when:** a manual run of a 3-node workflow completes through the
  local Inngest dev server.

### Step 9: Server actions (CRUD, publish, run)
- `src/features/workflows/server/workflowActions.ts`, every action behind
  `requirePlatformCap("workflows")` and audited:
  - `listWorkflows`, `getWorkflow`;
  - `createWorkflow`, `saveDraft(graph)` (validated);
  - `publishWorkflow`: creates a version, rebuilds `workflow_triggers` and
    activates it;
  - `pauseWorkflow`;
  - `listVersions`, `restoreVersion`;
  - `runNow(mode)`, `testNode(nodeId, sampleItems)`;
  - `listRuns`, `getRun` (steps included), `cancelRun`.
- **Isolation test:** staff without `workflows`, and non-staff users, are
  refused by every action.
- **Done when:** the isolation test is green.

### Step 10: The canvas editor
- Add `@xyflow/react`. Route `/platform/automations/[id]`, a client
  component, dynamically imported.
- **Palette** (left), by category: Declanșatoare, Date, Logică, AI, Trimite
  & conectează. Drag a node onto the canvas.
- **Canvas:**
  - ports and edges, mini-map, zoom, auto-layout;
  - delete, copy and paste;
  - undo and redo;
  - the draft is auto-saved, debounced.
- **Node panel** (right):
  - a form generated from the node's zod schema and UI hints (text, select,
    number, condition builder, key/value);
  - an **expression picker** listing the fields of earlier nodes, from the
    last test run;
  - "Testează nodul".
- **Top bar:**
  - name and status;
  - Rulează test;
  - Publică;
  - versions.
- After a test run, each node shows a badge with its item count and status.
  Clicking a node shows its input and output (table and JSON views).
- **Done when:** in Chrome, you can build Manual → Caută în Clienți (filter:
  billing past_due) → Notifică echipa, run a test, see the items, and
  publish.

### Step 11: List, Rulări, the cron trigger and the scheduler
- **List tab:** name, status, trigger summary, last run, 7-day runs and
  failures, Activează / Pauză, "Workflow nou".
- **Rulări tab:**
  - every run, filtered by workflow and status;
  - a run detail page with a step timeline and each step's input, output
    and error;
  - "Reîncearcă".
- **Trigger nodes:**
  - `trigger.manual`, with optional test JSON;
  - `trigger.schedule`: presets plus a raw cron, in Europe/Bucharest.
- **`src/inngest/workflow-scheduler.ts`**: a cron that runs every minute.
  1. It claims the due `workflow_triggers` with `FOR UPDATE SKIP LOCKED`.
  2. It calls `startRun`.
  3. It sets `next_run_at` with `cron-parser`.
- **Test:** next-run computation, including daylight-saving changes.
- **Done when:** a "every day at 09:00" workflow fires locally (with a
  shortened cron during the test).

**→ Check-in A.** Demo of the editor plus a scheduled workflow. Agree the
order for Phase B.

---

## Phase B: Events, webhooks, safety and outreach

> **Status (2026-10-21): built.** Steps 12–17 shipped, plus a "Trimite acces
> demo" node and the example workflow "Cerere demo → link demo pe e-mail".
> Not built: the optional `webhook.respond` node (sync response) and newsletter
> tags (no column; Step 17 writes cover Listă cold, Cereri demo and Activitate
> campanii). Env: `WORKFLOW_SECRET` (webhook tokens, unsubscribe links),
> `WORKFLOW_CREDENTIALS_KEY` (+ `_OLD_KEYS` for rotation),
> `WORKFLOW_FROM_ADDRESSES`, `WORKFLOW_EMAIL_DAILY_CAP`.

### Step 12: Platform events and the event trigger
- `src/lib/platform/events.ts`: `emitPlatformEvent(type, ids)`, which calls
  `inngest.send("platform/event")`. It is best-effort and never breaks the
  caller.
- **Hook points:**

  | Event | Hook point |
  |---|---|
  | New cabinet | Clerk webhook `organization.created`, first insert only |
  | Onboarding step and finish | `src/features/onboarding/server/actions.ts`, `operational.ts` |
  | Demo requested and status changed | `src/features/platform/server/demo.ts` |
  | Subscription activated, payment failed, subscription cancelled | `applyBillingOutcome` in `src/features/billing/server/webhook.ts` |
  | Newsletter signup | `newsletterActions.ts` |
  | Cold-list status changed | `campaignActions.ts` |

- `trigger.event` node: pick an event; the item contains the entity loaded
  by ID.
- `src/inngest/workflow-dispatch.ts`: on `platform/event`, find the active
  matching triggers and call `startRun` for each.
- **Test:** each hook emits once, and the dispatch matching.
- **Done when:** submitting a demo request locally starts a published
  workflow.

### Step 13: Webhook trigger and HTTP request node
- `src/lib/net/safe-fetch.ts`:
  - https only;
  - DNS resolved, and private, loopback, link-local and metadata ranges
    refused;
  - redirects re-checked;
  - 10 s timeout, 1 MB cap.
- **Inbound route** `src/app/api/workflows/hooks/[token]/route.ts`:
  - looks up the token by hash;
  - optional HMAC `X-NeuralMed-Signature` check with `timingSafeEqual`;
  - a body limit of 256 KB and a per-workflow rate limit;
  - returns `202 {runId}`.
- Nodes: `trigger.webhook` (shows the URL and secret), `http.request`, and
  `webhook.respond` (sync response, optional).
- **Test:** the SSRF cases, the HMAC check, the bad-token rejection.
- **Done when:** a `curl` with the right signature starts a run, and one
  without it gets a 401.

### Step 14: Encrypted credential store and the Conexiuni tab
- `src/lib/crypto/secretbox.ts`: AES-256-GCM, with the key from
  `WORKFLOW_CREDENTIALS_KEY` and a `key_id` so the key can be rotated.
- Migration: `workflow_credentials` (type, name, ciphertext, iv, key_id,
  created_by).
- **Actions:**
  - create, rename, delete, test;
  - plaintext is never returned; only the name and type are shown;
  - every action is audited.
- Types in this step: `http_header` (an API key header) and `slack_webhook`.
- **Test:**
  - round trip and tamper detection;
  - a test that no action result or run step contains the secret.
- **Done when:** an HTTP node can use a stored header credential.

### Step 15: Wait, approval, batches and sub-workflows
- `wait`: a duration or until a date, via `step.sleep` / `sleepUntil`.
- `approval`:
  1. it creates a `workflow_approvals` row (migration) showing the items
     about to go out, and pushes staff;
  2. `step.waitForEvent("workflow/approval.decided", { if: runId+nodeId,
     timeout })`; the timeout means rejected;
  3. the **Aprobări tab** has Aprobă / Respinge, with an editable message
     before approving.
- `batch`: splits the items and fans out child runs with `step.sendEvent`,
  throttled.
- `sub-workflow`: `step.invoke` on another published workflow.
- **Done when:**
  - a run waits, then resumes after approval;
  - an expired approval stops the run;
  - 2,000 rows process in batches.

### Step 16: Outreach e-mail with safety
- The `email` node gains:
  - external recipients;
  - **mode** transactional or marketing;
  - a whitelisted From address;
  - text or simple HTML.
- **Marketing mode:**
  - adds an unsubscribe link to the public page
    `src/app/dezabonare/[token]/page.tsx`, which writes to
    `prospect_opt_outs` or `newsletters`;
  - skips opted-out recipients, and the skip shows in the step output.
- **Caps:**
  - `workflow_send_log` (migration): channel, recipient hash, workflow, run;
  - at most once per recipient per workflow per N days;
  - a daily cap per workflow and a global cap;
  - Inngest `throttle` on sends.
- **Test:** opt-out skip, caps, the unsubscribe token round trip.
- **Done when:** a cold-list workflow sends only to opted-in addresses and
  respects the cap (verified with Resend in test mode).

### Step 17: Database writes
- Sources declare their allowed writes:
  - Listă cold: status, notes;
  - Activitate campanii: add an activity;
  - Newsletter: tags (migration if needed);
  - Cereri demo: status.
- Nodes `db.update` / `db.insert`. **No deletes.** Every write is audited,
  and test mode simulates writes.
- **Done when:** a workflow can move a cold target to "contactat" and log
  the activity.

**→ Check-in B.** Real outreach and lifecycle workflows running.

---

## Phase C: AI agents

### Step 18: Shared tool loop
- Extract the loop from `src/features/assistant/server/agent.ts` into
  `src/lib/ai/tool-loop.ts`: `runToolLoop({ system, messages, tools,
  execute, maxSteps, escalate, task, source })`.
- The assistant switches to it. **Its existing unit and isolation tests must
  stay green.**
- Add the task `workflow_agent` to `AI_TASKS` / `MODEL_BY_TASK` in
  `src/lib/ai/types.ts`.

### Step 19: The "Agent AI" node
- **Params:**
  - instructions (with expressions);
  - model (Rapid = Haiku, Avansat = Sonnet);
  - max steps (≤ 8);
  - run once per item or once for all items.
- **Tools, chosen with checkboxes:**
  - read-only queries on the selected data sources, using the same
    whitelist as `db.select`;
  - "Citește o pagină web" through `safe-fetch`;
  - "Dată / calcul".
  - **No send or write tools.**
- **Output:** text, or **structured JSON** from a field list defined in the
  node, enforced through a forced final tool call. Later nodes then use
  `{{ $json.scor }}`.
- Every call goes through `runClaude({ source: "tier1" })`, and usage is
  logged.
- **Budgets:** a monthly token budget per workflow and a global one, checked
  before each call.
- **Test:**
  - a fake model with tool calls and the structured output;
  - the agent cannot reach unselected tools;
  - the budget stop.
- **Done when:** the template "Cerere demo → Agent AI scor → Dacă scor > 7 →
  Notifică echipa" works end to end.

### Step 20: AI presets
- Clasifică (labels you define), Extrage (fields), Rezumă: one-shot nodes on
  the same engine, with no tools.

**→ Check-in C.**

---

## Phase D: External connectors

### Step 21: Google OAuth
- Add the routes `src/app/api/workflows/oauth/google/{start,callback}`:
  - state plus PKCE;
  - scopes requested per need: `gmail.send`, `drive.file`, `spreadsheets`;
  - the refresh token is stored in `workflow_credentials`;
  - refresh happens in the nodes.
- Use plain REST with fetch, no `googleapis` dependency, unless it is
  needed.

### Step 22: Gmail, Sheets and Drive nodes
- **Gmail:** send from the connected account. Same marketing, opt-out and
  cap guards as Resend.
- **Sheets:** read rows, append rows, update a row by key.
- **Drive:** upload a CSV or PDF built from the items, or text; create a
  folder.
- **Done when:** a "weekly report → Sheets append + Drive CSV" cron workflow
  runs.

### Step 23: Slack and WhatsApp
- **Slack:** a bot token (`chat:write`) or an incoming webhook; post to a
  channel.
- **WhatsApp:** approved Twilio templates only (`WHATSAPP_TEMPLATE_*`),
  through `sendTwilioWhatsApp`, with the opt-out check.

**→ Check-in D.**

---

## Phase E: Polish

### Step 24: Templates gallery
- Seeded JSON templates:
  - welcome sequence for a new cabinet;
  - payment failed;
  - inactive cabinet (daily cron on `platform_daily_stats`);
  - demo AI qualification;
  - weekly report;
  - cold sequence with approval.

### Step 25: Retry, pinned data and run retention
- Retry a run from its failed node.
- Pin a node's sample output in the editor.
- A purge cron for `workflow_run_steps` older than 30 days.

### Step 26: Roles and documentation
- Optional roles: a marketer can run and approve marketing workflows.
- The Documentație page `content/docs/platforma/automatizari.mdx`, a row in
  `docs/app-guide.md`, and the platform role table.

---

## Verification (across all steps)

- **Every step:** `npx tsc --noEmit`, lint, unit tests; plus isolation tests
  from Step 9 on; plus `docs:lint` in Step 26.
- **Engine steps** (8, 11–16, 19) are checked through the local Inngest dev
  server.
- **UI steps** (10, 11, 15, 16) are checked in Chrome.
- **Test mode never calls a sender.** A guard test spies on every sender
  module.

## Human steps (when the step needs them)

- **Step 2 onward:** apply each migration to production, and to the demo DB
  per the rule.
- **Step 14:** set `WORKFLOW_CREDENTIALS_KEY` in Vercel.
- **Step 16:** a separate sending domain for cold outreach (DNS in Resend).
- **Step 21:** in Google Cloud:
  - an OAuth client and redirect URI;
  - the consent screen (an **Internal** app if NeuralMed uses Google
    Workspace, otherwise Google verification for `gmail.send`);
  - the Drive and Sheets APIs enabled.
- **Step 23:** a Slack app installed in the workspace; WhatsApp templates
  approved in Twilio.
- **When it's needed:** an Inngest plan upgrade, if concurrency above 5 is
  needed.

## Open points (settled at check-ins)

- Is NeuralMed on Google Workspace? This decides Step 21.
- Do you want your own lists or tables inside workflows (n8n "Data
  tables")? They would be a Phase E addition.
- Which staff roles may run or approve workflows? This is Step 26.
