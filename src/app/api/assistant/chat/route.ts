import { NextResponse, type NextRequest } from "next/server";

import { encodeEvent, type AssistantStreamEvent } from "@/features/assistant/chatStream";
import { runAssistantTurn } from "@/features/assistant/server/agent";
import { prepareAssistantTurn, type AssistantRequestInput } from "@/features/assistant/server/chatRequest";

// The doctor's assistant, answering as it writes (ticket #102). The same
// checks as the server action (chatRequest.ts: physician of this cabinet,
// capped history), then Server-Sent Events: pieces of text, a reset when a
// step turns to a tool, and the final answer with its cards (chatStream.ts).
// Nothing is saved.

export const maxDuration = 120;

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as AssistantRequestInput | null;
  if (!body) return NextResponse.json({ error: "Mesaj invalid." }, { status: 400 });
  const prepared = await prepareAssistantTurn(body);
  if (!prepared.ok) return NextResponse.json({ error: prepared.error }, { status: prepared.status });
  const { ctx, ...turn } = prepared.turn;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AssistantStreamEvent) => controller.enqueue(encoder.encode(encodeEvent(event)));
      try {
        const result = await runAssistantTurn(ctx, turn, { onEvent: send });
        send({ type: "done", text: result.text, cards: result.cards, trace: result.trace });
      } catch (err) {
        console.error("[assistant] streamed turn failed:", err instanceof Error ? err.message : err);
        send({ type: "error", error: "Asistentul nu a putut răspunde — reîncercați." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
