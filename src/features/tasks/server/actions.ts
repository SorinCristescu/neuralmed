"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  listOpenTasksForContext,
  resolveTaskForContext,
  type StaffTask,
} from "@/features/tasks/server/tasks";
import { getPracticeContext } from "@/lib/auth/context";

// Clerk+Zod boundary over the tasks core (TASK-053). Visibility and write
// rights are RLS properties — these wrappers only authenticate and validate.

export async function getOpenTasks(): Promise<
  { ok: true; tasks: StaffTask[] } | { ok: false }
> {
  try {
    const ctx = await getPracticeContext();
    return { ok: true, tasks: await listOpenTasksForContext(ctx) };
  } catch {
    return { ok: false };
  }
}

const resolveSchema = z.object({
  taskId: z.uuid(),
  resolution: z.enum(["done", "dismissed"]),
});

export async function resolveTask(
  input: z.infer<typeof resolveSchema>,
): Promise<{ ok: boolean }> {
  const parsed = resolveSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  try {
    const ctx = await getPracticeContext();
    const result = await resolveTaskForContext(ctx, parsed.data);
    revalidatePath("/dashboard");
    return result;
  } catch {
    return { ok: false };
  }
}
