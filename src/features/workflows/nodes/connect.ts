import { z } from "zod";

import { defineNode, NodeError } from "@/features/workflows/registry";
import { resolveSecret } from "@/features/workflows/server/credentials";
import { safeFetch, SafeFetchError } from "@/lib/net/safe-fetch";

// Connectors (docs/plans/automatizari.md, steps 13–14). Both leave the
// platform, so a test run simulates them; both go through safeFetch (https
// only, no internal addresses) and read their keys from Conexiuni, never
// from the workflow itself.

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export const httpRequestNode = defineNode({
  type: "http.request",
  label: "Cerere HTTP",
  category: "send",
  description: "Apelează un serviciu extern (API) pentru fiecare element. Doar adrese https:// publice.",
  params: z.object({
    method: z.enum(METHODS).default("GET"),
    url: z.string().trim().min(1).max(2000),
    headers: z.array(z.object({ name: z.string().trim().min(1).max(100), value: z.unknown() })).max(20).default([]),
    body: z.string().max(100_000).optional(),
    credential: z.string().uuid().optional(),
  }),
  fields: [
    { key: "method", label: "Metodă", kind: "select", options: METHODS.map((m) => ({ value: m, label: m })) },
    { key: "url", label: "Adresă", kind: "text", expression: true, placeholder: "https://api.exemplu.ro/…" },
    { key: "credential", label: "Cheie API (opțional)", kind: "select", optionsFrom: "credentials:http_header", help: "Din Conexiuni. Se trimite ca antet; nu apare în istoricul rulărilor." },
    { key: "headers", label: "Alte antete", kind: "keyvalue", expression: true },
    { key: "body", label: "Corp (JSON sau text)", kind: "textarea", expression: true, help: "Pentru POST, PUT și PATCH." },
  ],
  required: ["url"],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "external",
  async execute(ctx, items) {
    const out = [];
    for (const it of items) {
      const p = ctx.params(it);
      const headers: Record<string, string> = Object.fromEntries(p.headers.map((h) => [h.name, String(h.value ?? "")]));
      if (p.body && !Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
        headers["Content-Type"] = typeof parseBody(p.body) === "string" ? "text/plain" : "application/json";
      }
      const res = await ctx.external(`${p.method} ${p.url}`, async () => {
        if (p.credential) {
          const key = await resolveSecret(p.credential, "http_header");
          headers[key.header] = key.value;
        }
        try {
          return await safeFetch(p.url, { method: p.method, headers, body: p.body });
        } catch (e) {
          if (e instanceof SafeFetchError) throw new NodeError(`„${ctx.node.name}”: ${e.message}`);
          throw e;
        }
      });
      out.push({
        ...it,
        http:
          "simulated" in res
            ? res
            : { status: res.status, ok: res.status < 400, body: parseBody(res.body), truncated: res.truncated },
      });
    }
    return { main: out };
  },
});

export const slackMessageNode = defineNode({
  type: "slack.message",
  label: "Mesaj Slack",
  category: "send",
  description: "Trimite un mesaj pe un canal Slack, printr-un webhook din Conexiuni (o dată pentru toate elementele).",
  params: z.object({
    credential: z.string().uuid(),
    text: z.string().trim().min(1).max(3000),
  }),
  fields: [
    { key: "credential", label: "Canal Slack", kind: "select", optionsFrom: "credentials:slack_webhook", help: "Adăugați webhook-ul în Automatizări → Conexiuni." },
    { key: "text", label: "Mesaj", kind: "textarea", expression: true },
  ],
  required: ["credential", "text"],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "external",
  async execute(ctx, items) {
    const p = ctx.params(items[0]);
    const res = await ctx.external("mesaj Slack", async () => {
      const { url } = await resolveSecret(p.credential, "slack_webhook");
      const r = await safeFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: p.text }),
      });
      if (r.status >= 300) throw new NodeError(`„${ctx.node.name}”: Slack a răspuns cu ${r.status}.`);
      return { sent: true };
    });
    return { main: items.map((it) => ({ ...it, slack: res })) };
  },
});
