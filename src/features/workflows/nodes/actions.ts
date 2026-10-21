import { z } from "zod";

import { sendViaResend } from "@/features/notifications/server/email";
import { notifyPlatformStaff } from "@/features/platform/server/staffNotify";
import { defineNode, NodeError } from "@/features/workflows/registry";
import {
  fromAddresses,
  globalDailyCap,
  isOptedOut,
  logSend,
  recipientHash,
  sentToday,
  sentWithin,
  unsubscribeUrl,
} from "@/features/workflows/server/outreach";
import { internalRecipients } from "@/features/workflows/server/recipients";
import { UNSUBSCRIBE_LISTS } from "@/features/workflows/unsubscribe";

// First action nodes (step 7). Both are "external": a test run simulates
// them, and the result is recorded on the items so the run history shows
// what was (or would have been) sent.

export const notifyStaffNode = defineNode({
  type: "notify-staff",
  label: "Notifică echipa",
  category: "send",
  description: "Trimite o notificare push echipei platformei (o singură dată pentru toate elementele).",
  params: z.object({
    title: z.string().trim().min(1).max(80),
    body: z.string().trim().min(1).max(240),
    url: z.string().startsWith("/").max(200).optional(),
  }),
  fields: [
    { key: "title", label: "Titlu", kind: "text", expression: true },
    { key: "body", label: "Text", kind: "textarea", expression: true },
    { key: "url", label: "Deschide pagina (opțional)", kind: "text", placeholder: "/platform/clients" },
  ],
  required: ["title", "body"],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "external",
  async execute(ctx, items) {
    const p = ctx.params(items[0]);
    await ctx.external(`notificare „${p.title}”`, () =>
      notifyPlatformStaff({ title: p.title, body: p.body, url: p.url ?? "/platform/automations" }),
    );
    return { main: items };
  },
});

// "Trimite e-mail" (steps 7 and 16). Three modes:
//   internal       only to the platform team (the step-7 behaviour, default)
//   transactional  to anyone, e.g. a reply to their own request
//   marketing      outreach: skips opted-out addresses, adds an unsubscribe
//                  link (and the one-click List-Unsubscribe headers)
// Outside the team, every send is logged (recipient hashed) and capped: at
// most once per recipient per workflow in N days, a daily cap per workflow,
// and a global daily cap. Skips are reported on the item, never silent.
const EMAIL_MODES = ["internal", "transactional", "marketing"] as const;

export const emailNode = defineNode({
  type: "email",
  label: "Trimite e-mail",
  category: "send",
  description: "Trimite un e-mail pentru fiecare element: echipei, unui client (tranzacțional) sau ca mesaj de marketing.",
  params: z.object({
    mode: z.enum(EMAIL_MODES).default("internal"),
    to: z.string().trim().email(),
    from: z.string().trim().max(200).optional(),
    subject: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(20_000),
    html: z.string().max(100_000).optional(),
    list: z.enum(UNSUBSCRIBE_LISTS).default("cold"),
    dedupeDays: z.coerce.number().int().min(0).max(365).default(30),
    dailyCap: z.coerce.number().int().min(1).max(5000).default(100),
  }),
  fields: [
    {
      key: "mode",
      label: "Tip",
      kind: "select",
      options: [
        { value: "internal", label: "Echipa platformei" },
        { value: "transactional", label: "Tranzacțional (răspuns la o cerere)" },
        { value: "marketing", label: "Marketing (cu dezabonare)" },
      ],
    },
    { key: "to", label: "Către", kind: "text", expression: true, placeholder: "{{ $json.email }}" },
    {
      key: "from",
      label: "De la",
      kind: "select",
      options: fromAddresses().map((a) => ({ value: a, label: a })),
      help: "Doar adresele aprobate (WORKFLOW_FROM_ADDRESSES).",
    },
    { key: "subject", label: "Subiect", kind: "text", expression: true },
    { key: "text", label: "Mesaj (text)", kind: "textarea", expression: true },
    { key: "html", label: "Mesaj HTML (opțional)", kind: "textarea", expression: true, help: "HTML simplu. Textul de mai sus rămâne varianta pentru clienții de e-mail fără HTML." },
    {
      key: "list",
      label: "Lista (marketing)",
      kind: "select",
      options: [
        { value: "cold", label: "Prospectare (listă cold)" },
        { value: "newsletter", label: "Newsletter" },
      ],
      help: "Dezabonații acestei liste sunt săriți; linkul de dezabonare îi scoate din ea.",
    },
    { key: "dedupeDays", label: "Nu retrimite aceleiași adrese timp de (zile)", kind: "number", help: "0 = fără limită. Nu se aplică echipei." },
    { key: "dailyCap", label: "Cel mult e-mailuri pe zi (acest workflow)", kind: "number" },
  ],
  required: ["to", "subject", "text"],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "external",
  async execute(ctx, items) {
    const first = ctx.params(items[0]);
    const team = first.mode === "internal" ? new Set(await internalRecipients()) : null;
    const today = first.mode === "internal" ? { workflow: 0, all: 0 } : await sentToday(ctx.workflowId);
    const globalCap = globalDailyCap();
    const allowedFrom = new Set(fromAddresses());
    const out = [];
    for (const it of items) {
      const p = ctx.params(it);
      const to = p.to.toLowerCase();
      if (p.from && !allowedFrom.has(p.from)) {
        throw new NodeError(`„${ctx.node.name}”: adresa „${p.from}” nu este aprobată ca expeditor.`);
      }
      if (p.mode === "internal") {
        if (!team!.has(to)) {
          throw new NodeError(`„${ctx.node.name}”: ${p.to} nu este în echipa platformei. Pentru clienți alegeți „Tranzacțional” sau „Marketing”.`);
        }
        const res = await ctx.external(`e-mail către ${p.to}`, () =>
          sendViaResend({ to: p.to, from: p.from, subject: p.subject, text: p.text, html: p.html || undefined }),
        );
        out.push({ ...it, email: typeof res === "boolean" ? { sent: res } : res });
        continue;
      }

      const hash = recipientHash(to);
      const skip = (reason: string) => out.push({ ...it, email: { sent: false, skipped: reason } });
      if (p.mode === "marketing" && (await isOptedOut(to, p.list))) {
        skip("dezabonat");
        continue;
      }
      if (await sentWithin(ctx.workflowId, hash, p.dedupeDays)) {
        skip(`a primit deja un e-mail în ultimele ${p.dedupeDays} zile`);
        continue;
      }
      if (today.workflow >= p.dailyCap || today.all >= globalCap) {
        skip("plafonul zilnic de e-mailuri a fost atins");
        continue;
      }

      let text = p.text;
      let html = p.html || undefined;
      let headers: Record<string, string> | undefined;
      if (p.mode === "marketing") {
        const url = unsubscribeUrl(to, p.list);
        text += `\n\n—\nNu mai doriți aceste e-mailuri? Dezabonare: ${url}`;
        if (html) html += `<p style="font-size:12px;color:#666">Nu mai doriți aceste e-mailuri? <a href="${url}">Dezabonare</a></p>`;
        headers = {
          "List-Unsubscribe": `<${url.replace("/dezabonare/", "/api/dezabonare/")}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        };
      }
      const res = await ctx.external(`e-mail ${p.mode === "marketing" ? "de marketing" : "tranzacțional"} către ${p.to}`, async () => {
        const sent = await sendViaResend({ to: p.to, from: p.from, subject: p.subject, text, html, headers });
        if (sent) await logSend(ctx.workflowId, ctx.runId, hash);
        return sent;
      });
      if (res === true) {
        today.workflow += 1;
        today.all += 1;
      }
      out.push({ ...it, email: typeof res === "boolean" ? { sent: res } : res });
    }
    return { main: out };
  },
});
