import type { AssistantCard } from "@/features/assistant/server/agent";
import type { TurnTrace } from "@/features/assistant/turnMemory";

// The assistant's answer as it is written (ticket #102): the events of the
// SSE route api/assistant/chat, and how the panel reads them. Client-safe.
//
//   text   a piece of the answer, to append;
//   reset  the model stopped writing to use a tool: what was shown of this
//          step is dropped (the answer is the last step's text, as before);
//   done   the final answer, with its cards and what it remembers (#99);
//   error  a refusal or a failure, in Romanian, to show instead.

export type AssistantStreamEvent =
  | { type: "text"; delta: string }
  | { type: "reset" }
  | { type: "done"; text: string; cards: AssistantCard[]; trace: TurnTrace[] }
  | { type: "error"; error: string };

/** One event on the wire. */
export function encodeEvent(event: AssistantStreamEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

/** The events of an SSE body, in order, as they arrive. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AssistantStreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let end = buffer.indexOf("\n\n");
    while (end !== -1) {
      const chunk = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = chunk
        .split("\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => l.slice(6))
        .join("\n");
      if (data) yield JSON.parse(data) as AssistantStreamEvent;
      end = buffer.indexOf("\n\n");
    }
    if (done) return;
  }
}
