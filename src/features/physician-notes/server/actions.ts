"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { sendPhysicianNoteForContext, type SendNoteResult } from "@/features/physician-notes/server/notes";
import { getPracticeContext } from "@/lib/auth/context";

// A Notă de la medic written in the Fișa (ticket #92). Who may send it, and to
// whom, is decided in notes.ts and by the database (0127).

export async function sendPhysicianNote(input: { patientId: string; body: string }): Promise<SendNoteResult> {
  const id = z.uuid().safeParse(input.patientId);
  if (!id.success) return { ok: false, error: "invalid" };
  const ctx = await getPracticeContext();
  const result = await sendPhysicianNoteForContext(ctx, { patientId: id.data, body: input.body, source: "record" });
  if (result.ok) revalidatePath(`/patients/${id.data}`);
  return result;
}
