import { z } from "zod";

import { sendViaResend } from "@/features/notifications/server/email";
import { notifyPlatformStaff } from "@/features/platform/server/staffNotify";
import { defineNode, NodeError } from "@/features/workflows/registry";
import { internalRecipients } from "@/features/workflows/server/recipients";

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

export const emailNode = defineNode({
  type: "email",
  label: "Trimite e-mail",
  category: "send",
  description: "Trimite un e-mail pentru fiecare element. Deocamdată doar către echipa platformei.",
  params: z.object({
    to: z.string().trim().email(),
    subject: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(20_000),
  }),
  fields: [
    { key: "to", label: "Către", kind: "text", expression: true, help: "Adresa unui coleg din echipă." },
    { key: "subject", label: "Subiect", kind: "text", expression: true },
    { key: "text", label: "Mesaj", kind: "textarea", expression: true },
  ],
  required: ["to", "subject", "text"],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "external",
  async execute(ctx, items) {
    const allowed = new Set(await internalRecipients());
    const out = [];
    for (const it of items) {
      const p = ctx.params(it);
      if (!allowed.has(p.to.toLowerCase())) {
        throw new NodeError(`„${ctx.node.name}”: ${p.to} nu este în echipa platformei. E-mailurile către clienți vin într-un pas următor.`);
      }
      const res = await ctx.external(`e-mail către ${p.to}`, () =>
        sendViaResend({ to: p.to, subject: p.subject, text: p.text }),
      );
      out.push({ ...it, email: typeof res === "boolean" ? { sent: res } : res });
    }
    return { main: out };
  },
});
