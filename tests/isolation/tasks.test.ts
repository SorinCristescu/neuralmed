import { randomUUID } from "node:crypto";

import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";

import { runReceptionAgent } from "@/features/reception/server/agent";
import { recordInboundWhatsAppMessage } from "@/features/reception/server/conversation";
import {
  createSystemTask,
  listOpenTasksForContext,
  resolveTaskForContext,
} from "@/features/tasks/server/tasks";
import type { PracticeContext } from "@/lib/auth/context";
import type { runClaude } from "@/lib/ai/client";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  members,
  practices,
} from "@/lib/db/tier1/schema";

// TASK-053 (CI-blocking, live DB): bot handoff and triage alert both create
// tasks visible to the right roles (roadmap verify), and the 0017 RLS shape
// holds — assistant tasks for assistants/admins, physician-scoped tasks for
// that physician alone, nothing across practices.

async function seedPractice() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_tasks_${suffix}`,
      name: "Cabinet Tasks",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  await db1.insert(cabinetTelephony).values({
    practiceId: practice.id,
    realPhone: "+40212000000",
    twilioNumber: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
    forwardingVerified: true,
    aiReceptionEnabled: true,
  });

  const member = async (role: string, name: string, isAdmin = false) => {
    const [row] = await db1
      .insert(members)
      .values({
        practiceId: practice.id,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role,
        isAdmin,
        displayName: name,
        specialty: role === "physician" ? "cardiologie" : undefined,
      })
      .returning({ id: members.id });
    return row.id;
  };
  const ctx = (
    memberId: string,
    isAdmin: boolean,
    clinicalRole: PracticeContext["clinicalRole"],
  ) =>
    ({ practiceId: practice.id, memberId, isAdmin, clinicalRole }) as PracticeContext;

  return {
    practiceId: practice.id,
    assistantCtx: ctx(await member("assistant", "Asistenta"), false, "assistant"),
    adminCtx: ctx(await member("none", "Admin", true), true, "none"),
    physicianCtx: ctx(await member("physician", "Dr. Unu"), false, "physician"),
    otherPhysicianCtx: ctx(await member("physician", "Dr. Doi"), false, "physician"),
  };
}

const sid = () => `SM${randomUUID().replace(/-/g, "")}`;
const phone = () =>
  `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

describe("tier2.tasks (TASK-053)", () => {
  it("agent handoff creates an assistant-visible task with conversation context", async () => {
    const clinic = await seedPractice();
    const patientPhone = phone();
    const recorded = await recordInboundWhatsAppMessage({
      practiceId: clinic.practiceId,
      patientPhone,
      body: "buna ziua",
      twilioSid: sid(),
    });
    if (recorded.duplicate) throw new Error("unexpected duplicate");

    // Turn 1 is the deterministic disclosure greeting — no model involved.
    const never = (async () => {
      throw new Error("model must not run during disclosure");
    }) as unknown as typeof runClaude;
    const greeting = await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: recorded.conversationId },
      { runClaudeFn: never },
    );
    expect(greeting).toContain("asistentul virtual");
    await recordInboundWhatsAppMessage({
      practiceId: clinic.practiceId,
      patientPhone,
      body: "vreau sa vorbesc cu cineva",
      twilioSid: sid(),
    });

    // Scripted model: immediate handoff.
    const scripted = (async () =>
      ({
        id: "msg",
        type: "message",
        role: "assistant",
        model: "scripted",
        content: [
          {
            type: "tool_use",
            id: "t1",
            name: "handoff",
            input: { reason: "pacientul cere un om" },
          },
        ],
        stop_reason: "tool_use",
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }) as unknown as Anthropic.Message) as unknown as typeof runClaude;

    await runReceptionAgent(
      { practiceId: clinic.practiceId, conversationId: recorded.conversationId },
      { runClaudeFn: scripted },
    );

    const tasks = await listOpenTasksForContext(clinic.assistantCtx);
    const mine = tasks.filter(
      (t) =>
        (t.detail as { conversationId?: string }).conversationId ===
        recorded.conversationId,
    );
    expect(mine).toHaveLength(1);
    expect(mine[0].source).toBe("reception_handoff");
    expect((mine[0].detail as { reason: string }).reason).toBe(
      "pacientul cere un om",
    );
  });

  it("urgency-triage tasks are visible to assistants AND admins, not physicians", async () => {
    const clinic = await seedPractice();
    const { taskId } = await createSystemTask({
      practiceId: clinic.practiceId,
      assigneeRole: "assistant",
      source: "urgency_triage",
      detail: { matched: "durere in piept", patientPhone: phone() },
    });

    const visible = async (ctx: PracticeContext) =>
      (await listOpenTasksForContext(ctx)).some((t) => t.id === taskId);
    expect(await visible(clinic.assistantCtx)).toBe(true);
    expect(await visible(clinic.adminCtx)).toBe(true);
    expect(await visible(clinic.physicianCtx)).toBe(false);
  });

  it("physician-scoped tasks are that physician's alone", async () => {
    const clinic = await seedPractice();
    const { taskId } = await createSystemTask({
      practiceId: clinic.practiceId,
      assigneeRole: "physician",
      physicianId: clinic.physicianCtx.memberId,
      source: "followup_urgent",
      detail: { note: "test" },
    });

    const visible = async (ctx: PracticeContext) =>
      (await listOpenTasksForContext(ctx)).some((t) => t.id === taskId);
    expect(await visible(clinic.physicianCtx)).toBe(true);
    expect(await visible(clinic.otherPhysicianCtx)).toBe(false);
    expect(await visible(clinic.assistantCtx)).toBe(false);
  });

  it("tasks never cross practices, and resolution is first-wins", async () => {
    const clinic = await seedPractice();
    const foreign = await seedPractice();
    const { taskId } = await createSystemTask({
      practiceId: clinic.practiceId,
      assigneeRole: "assistant",
      source: "reception_handoff",
      detail: {},
    });

    expect(
      (await listOpenTasksForContext(foreign.assistantCtx)).some(
        (t) => t.id === taskId,
      ),
    ).toBe(false);

    // Foreign practice cannot resolve it either (RLS, not app logic).
    expect(
      await resolveTaskForContext(foreign.assistantCtx, {
        taskId,
        resolution: "done",
      }),
    ).toEqual({ ok: false });

    expect(
      await resolveTaskForContext(clinic.assistantCtx, {
        taskId,
        resolution: "done",
      }),
    ).toEqual({ ok: true });
    // Already resolved — second resolution reports failure, changes nothing.
    expect(
      await resolveTaskForContext(clinic.adminCtx, {
        taskId,
        resolution: "dismissed",
      }),
    ).toEqual({ ok: false });
  });
});
