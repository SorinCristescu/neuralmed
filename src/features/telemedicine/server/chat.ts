import "server-only";

import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import { ownPortalAppointment } from "@/features/portal/server/appointments";
import { sniffLabDocType } from "@/features/lab/sniff";
import { CHAT_MAX_BODY, CHAT_MAX_BYTES, chatOpen, checkChatFiles, safeFileName } from "@/features/telemedicine/chat";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext, runWithPatientContext, type PatientPortalContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, teleconsultChatHeads, teleconsultOutcomes } from "@/lib/db/tier1/schema";
import { storageAdmin } from "@/lib/storage/client";

// The chat of a Teleconsultație (#254, plan T5, Q-B6, Q-B11): the patient and
// the appointment's doctor, from the booking until the call ends; then it is
// read-only. Messages and files are clinical data: tier2 under RLS (0149) and
// a private bucket. Files go up straight to storage with a signed URL (the
// Suport model), under pending/<sender>/; on send the server reads them back,
// keeps only what the bytes prove is a JPEG, PNG or PDF, and moves them to
// <practice>/<appointment>/. Both sides poll the tier1 head (a count) and read
// the messages only when it moves.

export const CHAT_BUCKET = "teleconsult-files";
const VIEW_TTL_SECONDS = 600;

export type ChatActor = { kind: "patient"; ctx: PatientPortalContext } | { kind: "doctor"; ctx: PracticeContext };
type Result = { ok: true } | { ok: false; message: string };
const NOT_FOUND: { ok: false; message: string } = { ok: false, message: "Teleconsultația nu a fost găsită." };

type Appt = { id: string; practiceId: string; patientRef: string; physicianId: string; status: string; endsAt: Date };

/** The Teleconsultație, if this actor is one of its two sides. */
async function sideOf(actor: ChatActor, appointmentId: string): Promise<(Appt & { open: boolean }) | null> {
  let appt: Appt | null = null;
  if (actor.kind === "patient") {
    const a = await ownPortalAppointment(actor.ctx, appointmentId);
    if (a && a.modality === "video") {
      appt = { id: a.id, practiceId: a.practiceId, patientRef: a.patientRef, physicianId: a.physicianId, status: a.status, endsAt: new Date(a.endsAt) };
    }
  } else {
    const [a] = await db1
      .select({
        id: appointments.id,
        practiceId: appointments.practiceId,
        patientRef: appointments.patientRef,
        physicianId: appointments.physicianId,
        status: appointments.status,
        endsAt: appointments.endsAt,
        modality: appointments.modality,
      })
      .from(appointments)
      .where(and(eq(appointments.id, appointmentId), eq(appointments.practiceId, actor.ctx.practiceId)));
    // Only the appointment's own doctor (Q-C6).
    if (a && a.modality === "video" && a.physicianId === actor.ctx.memberId) appt = a;
  }
  if (!appt) return null;
  const [o] = await db1.select({ outcome: teleconsultOutcomes.outcome }).from(teleconsultOutcomes).where(eq(teleconsultOutcomes.appointmentId, appointmentId));
  return { ...appt, open: chatOpen({ status: appt.status, endsAt: appt.endsAt, outcome: o?.outcome ?? null }) };
}

function inTier2<T>(actor: ChatActor, fn: Parameters<typeof runWithPatientContext<T>>[1]): Promise<T> {
  return actor.kind === "patient"
    ? runWithPatientContext(actor.ctx, fn)
    : runWithAuditedPracticeContext(actor.ctx, { action: "teleconsult_chat.read", resourceTable: "tier2.teleconsult_messages" }, fn);
}

/** The cheap poll: how many messages, and whether one may still write. */
export async function chatHead(actor: ChatActor, appointmentId: string): Promise<{ count: number; open: boolean } | null> {
  const side = await sideOf(actor, appointmentId);
  if (!side) return null;
  const [h] = await db1.select({ count: teleconsultChatHeads.messageCount }).from(teleconsultChatHeads).where(eq(teleconsultChatHeads.appointmentId, appointmentId));
  return { count: h?.count ?? 0, open: side.open };
}

export type ChatMessage = {
  id: string;
  author: "patient" | "doctor";
  body: string;
  createdAt: string;
  files: { id: string; name: string; mime: string; url: string | null }[];
};

export async function readChat(actor: ChatActor, appointmentId: string): Promise<{ open: boolean; messages: ChatMessage[] } | null> {
  const side = await sideOf(actor, appointmentId);
  if (!side) return null;
  const rows = await inTier2(actor, async (tx) => {
    const messages = (await tx.execute(sql`
      select id, author, body, created_at from tier2.teleconsult_messages
       where appointment_id = ${appointmentId} and patient_id = ${side.patientRef}
       order by created_at limit 500
    `)) as unknown as { id: string; author: "patient" | "doctor"; body: string; created_at: string | Date }[];
    const files = messages.length
      ? ((await tx.execute(sql`
          select id, message_id, file_name, mime, storage_path from tier2.teleconsult_attachments
           where message_id = any(${sql`ARRAY[${sql.join(messages.map((m) => sql`${m.id}`), sql`, `)}]::uuid[]`})
           order by created_at
        `)) as unknown as { id: string; message_id: string; file_name: string; mime: string; storage_path: string }[])
      : [];
    return { messages, files };
  });
  const urls = new Map<string, string>();
  for (const f of rows.files) {
    const { data } = await storageAdmin.storage.from(CHAT_BUCKET).createSignedUrl(f.storage_path, VIEW_TTL_SECONDS);
    if (data?.signedUrl) urls.set(f.id, data.signedUrl);
  }
  return {
    open: side.open,
    messages: rows.messages.map((m) => ({
      id: m.id,
      author: m.author,
      body: m.body,
      createdAt: new Date(m.created_at).toISOString(),
      files: rows.files
        .filter((f) => f.message_id === m.id)
        .map((f) => ({ id: f.id, name: f.file_name, mime: f.mime, url: urls.get(f.id) ?? null })),
    })),
  };
}

// ── Files ─────────────────────────────────────────────────────────────────

let bucketReady = false;
async function ensureBucket(): Promise<void> {
  if (bucketReady) return;
  const { error } = await storageAdmin.storage.createBucket(CHAT_BUCKET, { public: false });
  if (error && !/already exists/i.test(error.message)) throw error;
  bucketReady = true;
}

const senderKey = (actor: ChatActor) =>
  actor.kind === "patient" ? `p_${actor.ctx.clerkUserId.replace(/[^A-Za-z0-9_-]/g, "")}` : `m_${actor.ctx.memberId}`;
const pendingPrefix = (actor: ChatActor) => `pending/${senderKey(actor)}/`;
const PENDING_RE = /^pending\/[A-Za-z0-9_-]+\/[0-9a-f-]{36}$/;

export async function prepareChatUploads(
  actor: ChatActor,
  appointmentId: string,
  files: { mime: string; size: number }[],
): Promise<{ ok: true; uploads: { path: string; signedUrl: string }[] } | { ok: false; message: string }> {
  const side = await sideOf(actor, appointmentId);
  if (!side) return NOT_FOUND;
  if (!side.open) return { ok: false, message: "Mesajele s-au închis odată cu teleconsultația." };
  const problem = checkChatFiles(files);
  if (problem) return { ok: false, message: problem };
  await ensureBucket();
  const uploads: { path: string; signedUrl: string }[] = [];
  for (let i = 0; i < files.length; i++) {
    const path = `${pendingPrefix(actor)}${randomUUID()}`;
    const { data, error } = await storageAdmin.storage.from(CHAT_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return { ok: false, message: "Încărcarea nu a putut începe. Încercați din nou." };
    uploads.push({ path, signedUrl: data.signedUrl });
  }
  return { ok: true, uploads };
}

const MIME = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg" } as const;

export async function sendChat(
  actor: ChatActor,
  appointmentId: string,
  input: { body: string; files?: { path: string; name: string }[] },
): Promise<Result> {
  const body = input.body.trim();
  const files = input.files ?? [];
  if (!body && files.length === 0) return { ok: false, message: "Scrieți un mesaj sau atașați un fișier." };
  if (body.length > CHAT_MAX_BODY) return { ok: false, message: `Mesajul are cel mult ${CHAT_MAX_BODY} de caractere.` };
  const side = await sideOf(actor, appointmentId);
  if (!side) return NOT_FOUND;
  if (!side.open) return { ok: false, message: "Mesajele s-au închis odată cu teleconsultația." };
  if (files.length > 3) return { ok: false, message: "Atașați cel mult 3 fișiere." };

  // Read back what the sender uploaded; keep only what the bytes prove.
  const checked: { pending: string; final: string; mime: string; size: number; name: string }[] = [];
  for (const f of files) {
    if (!PENDING_RE.test(f.path) || !f.path.startsWith(pendingPrefix(actor))) {
      return { ok: false, message: "Un fișier nu a fost încărcat de dumneavoastră." };
    }
    const { data, error } = await storageAdmin.storage.from(CHAT_BUCKET).download(f.path);
    if (error || !data) return { ok: false, message: "Un fișier nu s-a încărcat. Atașați-l din nou." };
    const bytes = new Uint8Array(await data.arrayBuffer());
    if (bytes.length === 0 || bytes.length > CHAT_MAX_BYTES) return { ok: false, message: "Un fișier are cel mult 10 MB." };
    const type = sniffLabDocType(bytes);
    if (type !== "pdf" && type !== "png" && type !== "jpg") return { ok: false, message: "Atașați doar imagini (JPEG, PNG) sau PDF." };
    const final = `${side.practiceId}/${appointmentId}/${randomUUID()}.${type}`;
    const up = await storageAdmin.storage.from(CHAT_BUCKET).upload(final, new Blob([bytes as BlobPart], { type: MIME[type] }), { contentType: MIME[type] });
    if (up.error) return { ok: false, message: "Un fișier nu s-a putut salva. Încercați din nou." };
    checked.push({ pending: f.path, final, mime: MIME[type], size: bytes.length, name: safeFileName(f.name) });
  }

  const messageId = randomUUID();
  const write = async (tx: Parameters<Parameters<typeof runWithPatientContext>[1]>[0]) => {
    await tx.execute(sql`
      insert into tier2.teleconsult_messages (id, practice_id, patient_id, appointment_id, author, author_member_id, author_clerk_user_id, body)
      values (${messageId}, ${side.practiceId}, ${side.patientRef}, ${appointmentId}, ${actor.kind},
              ${actor.kind === "doctor" ? actor.ctx.memberId : null},
              ${actor.kind === "patient" ? actor.ctx.clerkUserId : null}, ${body})
    `);
    for (const f of checked) {
      await tx.execute(sql`
        insert into tier2.teleconsult_attachments (message_id, practice_id, patient_id, storage_path, mime, size_bytes, file_name)
        values (${messageId}, ${side.practiceId}, ${side.patientRef}, ${f.final}, ${f.mime}, ${f.size}, ${f.name})
      `);
    }
  };
  try {
    if (actor.kind === "patient") await runWithPatientContext(actor.ctx, write);
    else await runWithAuditedPracticeContext(actor.ctx, { action: "teleconsult_chat.write", resourceTable: "tier2.teleconsult_messages" }, write);
  } catch (err) {
    if (checked.length) await storageAdmin.storage.from(CHAT_BUCKET).remove(checked.map((f) => f.final));
    console.error("[teleconsult-chat] send failed:", err instanceof Error ? err.message : err);
    return { ok: false, message: "Mesajul nu a putut fi trimis. Încercați din nou." };
  }
  if (checked.length) await storageAdmin.storage.from(CHAT_BUCKET).remove(checked.map((f) => f.pending));
  await db1
    .insert(teleconsultChatHeads)
    .values({ appointmentId, practiceId: side.practiceId, messageCount: 1, lastMessageAt: new Date() })
    .onConflictDoUpdate({
      target: teleconsultChatHeads.appointmentId,
      set: { messageCount: sql`${teleconsultChatHeads.messageCount} + 1`, lastMessageAt: new Date() },
    });
  return { ok: true };
}
