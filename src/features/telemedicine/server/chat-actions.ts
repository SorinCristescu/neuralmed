"use server";

import { z } from "zod";

import { portalContextFromClerk } from "@/features/portal/server/actions";
import {
  chatHead,
  prepareChatUploads,
  readChat,
  sendChat,
  type ChatActor,
  type ChatMessage,
} from "@/features/telemedicine/server/chat";
import { getPracticeContext } from "@/lib/auth/context";

// The chat's actions (#254). «patient» comes from the verified Clerk session
// (the portal), «doctor» from the practice context; chat.ts checks each is a
// side of that Teleconsultație.

const id = z.uuid();
const side = z.enum(["patient", "doctor"]);
const filesIn = z.array(z.object({ mime: z.string().max(100), size: z.number().int().nonnegative() })).max(3);
const sentFiles = z.array(z.object({ path: z.string().max(200), name: z.string().max(300) })).max(3);
const INVALID = { ok: false, message: "Date invalide." } as const;

async function actorFor(who: string): Promise<ChatActor | null> {
  const s = side.safeParse(who);
  if (!s.success) return null;
  if (s.data === "patient") {
    const ctx = await portalContextFromClerk();
    return ctx ? { kind: "patient", ctx } : null;
  }
  return { kind: "doctor", ctx: await getPracticeContext() };
}

export async function getChatHead(who: string, appointmentId: string): Promise<{ count: number; open: boolean } | null> {
  const actor = id.safeParse(appointmentId).success ? await actorFor(who) : null;
  return actor ? chatHead(actor, appointmentId) : null;
}

export async function getChat(who: string, appointmentId: string): Promise<{ open: boolean; messages: ChatMessage[] } | null> {
  const actor = id.safeParse(appointmentId).success ? await actorFor(who) : null;
  return actor ? readChat(actor, appointmentId) : null;
}

export async function prepareChatFiles(who: string, appointmentId: string, files: { mime: string; size: number }[]) {
  const parsed = filesIn.safeParse(files);
  const actor = id.safeParse(appointmentId).success && parsed.success ? await actorFor(who) : null;
  return actor ? prepareChatUploads(actor, appointmentId, parsed.data!) : INVALID;
}

export async function sendChatMessage(who: string, appointmentId: string, body: string, files: { path: string; name: string }[] = []) {
  const parsed = sentFiles.safeParse(files);
  const actor = id.safeParse(appointmentId).success && parsed.success && typeof body === "string" ? await actorFor(who) : null;
  return actor ? sendChat(actor, appointmentId, { body: body.slice(0, 4000), files: parsed.data! }) : INVALID;
}
