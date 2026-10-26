import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AssistantStreamEvent } from "@/features/assistant/chatStream";

// Ticket #102: the streaming route keeps the server action's checks
// (prepareAssistantTurn) and sends the turn's events, then the final answer.

const prepare = vi.hoisted(() => ({ fn: vi.fn() }));
const turn = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@/features/assistant/server/chatRequest", () => ({ prepareAssistantTurn: prepare.fn }));
vi.mock("@/features/assistant/server/agent", () => ({ runAssistantTurn: turn.fn }));

import { readEvents } from "@/features/assistant/chatStream";
import { POST } from "@/app/api/assistant/chat/route";

const request = (body: unknown) =>
  new Request("https://app/api/assistant/chat", { method: "POST", body: JSON.stringify(body) }) as never;

async function eventsOf(res: Response) {
  const out: AssistantStreamEvent[] = [];
  for await (const e of readEvents(res.body!)) out.push(e);
  return out;
}

describe("POST /api/assistant/chat", () => {
  beforeEach(() => {
    prepare.fn.mockReset();
    turn.fn.mockReset();
  });

  it("refuses a member who is not a physician, as the server action does", async () => {
    prepare.fn.mockResolvedValue({ ok: false, error: "Asistentul este disponibil doar medicilor.", status: 403 });
    const res = await POST(request({ history: [{ role: "user", content: "Salut" }] }));
    expect(res.status).toBe(403);
    expect(turn.fn).not.toHaveBeenCalled();
  });

  it("streams the pieces of text, then the final answer with its cards", async () => {
    prepare.fn.mockResolvedValue({
      ok: true,
      turn: { ctx: { practiceId: "p" }, physicianName: "Dr. A", history: [{ role: "user", content: "Salut" }], page: null },
    });
    turn.fn.mockImplementation(async (_ctx, _input, deps: { onEvent: (e: AssistantStreamEvent) => void }) => {
      deps.onEvent({ type: "text", delta: "Caut" });
      deps.onEvent({ type: "reset" });
      deps.onEvent({ type: "text", delta: "Bună ziua." });
      return { text: "Bună ziua.", cards: [{ tool: "getSchedule", data: { items: [] } }], trace: [], escalated: false };
    });
    const res = await POST(request({ history: [{ role: "user", content: "Salut" }] }));
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");
    expect(await eventsOf(res)).toEqual([
      { type: "text", delta: "Caut" },
      { type: "reset" },
      { type: "text", delta: "Bună ziua." },
      { type: "done", text: "Bună ziua.", cards: [{ tool: "getSchedule", data: { items: [] } }], trace: [] },
    ]);
  });

  it("ends with an error event, in Romanian, when the turn fails", async () => {
    prepare.fn.mockResolvedValue({ ok: true, turn: { ctx: {}, physicianName: "Dr. A", history: [], page: null } });
    turn.fn.mockRejectedValue(new Error("boom"));
    const res = await POST(request({ history: [{ role: "user", content: "Salut" }] }));
    expect(await eventsOf(res)).toEqual([{ type: "error", error: "Asistentul nu a putut răspunde — reîncercați." }]);
  });
});
