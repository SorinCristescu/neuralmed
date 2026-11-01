import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { resolveDemoSender } from "@/features/support/server/resolveDemoSender";
import { localViewer } from "@/features/support/server/viewer";
import { parseNewTicket, parseReply } from "@/features/support/support";
import { isDemo } from "@/lib/demo/mode";
import { bearerMatches } from "@/lib/http/bearer";

// Suport relay (#228, docs/plans/suport-cabinete.md §4): the demo deployment
// keeps no sesizări (its database is wiped nightly), so its Suport screens
// call this route on PRODUCTION, server to server, with SUPPORT_RELAY_SECRET.
// Production reads the Clerk user itself (resolveDemoSender) and serves the
// visitor's own sesizări only. Never served by the demo (proxy blocklist + 404).

const id = z.uuid();
const identity = { clerkUserId: z.string().min(1).max(64), orgId: z.string().max(64).nullable().optional() };

const Body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list"), ...identity }),
  z.object({ op: z.literal("thread"), id, ...identity }),
  z.object({ op: z.literal("markRead"), id, ...identity }),
  z.object({ op: z.literal("reply"), id, body: z.string().max(10_000), ...identity }),
  z.object({
    op: z.literal("prepareUploads"),
    files: z.array(z.object({ mime: z.string().max(40), size: z.number() })).max(10),
    ...identity,
  }),
  z.object({
    op: z.literal("create"),
    input: z.object({ category: z.string(), subject: z.string(), body: z.string(), pagePath: z.string().nullable() }),
    attachments: z.array(z.string().max(200)).max(10),
    meta: z.object({ userAgent: z.string().max(1000).nullable(), appVersion: z.string().max(64).nullable() }),
    ...identity,
  }),
]);

export async function POST(request: NextRequest) {
  if (isDemo()) return new NextResponse(null, { status: 404 });
  if (!bearerMatches(request.headers.get("authorization"), process.env.SUPPORT_RELAY_SECRET)) {
    return new NextResponse(null, { status: 401 });
  }
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const b = parsed.data;

  const sender = await resolveDemoSender(b.clerkUserId, b.orgId ?? null);
  if (!sender) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const viewer = localViewer(sender);

  switch (b.op) {
    case "list":
      return NextResponse.json(await viewer.list());
    case "thread":
      return NextResponse.json(await viewer.thread(b.id));
    case "markRead":
      await viewer.markRead(b.id);
      return NextResponse.json({ ok: true });
    case "reply": {
      const body = parseReply(b.body);
      if (!body) return NextResponse.json({ ok: false, message: "Scrieți răspunsul." });
      return NextResponse.json(await viewer.reply(b.id, body));
    }
    case "prepareUploads":
      return NextResponse.json(await viewer.prepareUploads(b.files));
    case "create": {
      const input = parseNewTicket(b.input);
      if (!input.ok) return NextResponse.json({ ok: false, message: input.message });
      return NextResponse.json(await viewer.create(input.value, b.attachments, b.meta));
    }
  }
}
