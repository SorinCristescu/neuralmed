import { WebSocketServer, type WebSocket } from "ws";

import { StreamSession } from "../../src/features/voice/stream-session";

// Voice-relay WS service (TASK-072, FR-020). The always-on process that
// hosts Twilio Media Streams — Next.js serverless can't hold a long-lived
// bidirectional WebSocket (architecture note: src/lib/messaging/voice.ts).
// Run: `npm run voice:relay` (env: PORT, default 8081). Deploy on an
// always-on host and point VOICE_STREAM_URL (wss://…) at it.
//
// TASK-072 scope: accept the stream, parse frames, log lifecycle (IDs only,
// never audio content). TASK-073 plugs the Flux STT ⇄ agent ⇄ ElevenLabs
// TTS loop into the session hooks.

const port = Number(process.env.PORT ?? 8081);
const wss = new WebSocketServer({ port, path: "/stream" });

wss.on("connection", (ws: WebSocket) => {
  const session = new StreamSession({
    onStart: (start) => {
      // IDs only — the caller's audio never hits a log.
      console.log(
        `[voice-relay] stream ${start.streamSid} start — call ${start.callSid}, practice ${start.practiceId}`,
      );
    },
    onAudio: () => {
      // TASK-073: feed Flux STT here; on utterance end run the voice agent
      // and stream ElevenLabs TTS back via session.outboundMediaFrame().
    },
    onStop: () => {
      console.log(`[voice-relay] stream stopped`);
      ws.close();
    },
  });

  ws.on("message", (data) => session.handleMessage(String(data)));
  ws.on("error", (err) => console.error("[voice-relay] ws error:", err.message));
});

console.log(`[voice-relay] listening on :${port}/stream`);
