import { describe, expect, it } from "vitest";

import { encodeEvent, readEvents, type AssistantStreamEvent } from "@/features/assistant/chatStream";

// Ticket #102: the assistant's answer travels as Server-Sent Events. Reading
// must not depend on how the network cuts the bytes.

function bodyOf(text: string, cuts: number[]): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  const parts: Uint8Array[] = [];
  let from = 0;
  for (const at of [...cuts, bytes.length]) {
    parts.push(bytes.slice(from, at));
    from = at;
  }
  return new ReadableStream({
    start(c) {
      for (const p of parts) c.enqueue(p);
      c.close();
    },
  });
}

async function all(body: ReadableStream<Uint8Array>) {
  const out: AssistantStreamEvent[] = [];
  for await (const e of readEvents(body)) out.push(e);
  return out;
}

describe("assistant chat stream", () => {
  const events: AssistantStreamEvent[] = [
    { type: "text", delta: "Bună " },
    { type: "reset" },
    { type: "text", delta: "ziua, ă î ș ț." },
    { type: "done", text: "ziua, ă î ș ț.", cards: [], trace: [] },
  ];
  const wire = events.map(encodeEvent).join("");

  it("reads back every event, in order", async () => {
    expect(await all(bodyOf(wire, []))).toEqual(events);
  });

  it("reads the same events whatever the chunk boundaries, inside a diacritic too", async () => {
    const cuts = [1, 7, 20, 33, 34, 50, wire.length - 3];
    expect(await all(bodyOf(wire, cuts))).toEqual(events);
  });
});
