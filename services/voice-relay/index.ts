import { WebSocketServer, type WebSocket } from "ws";

import { StreamSession, type StreamStart } from "../../src/features/voice/stream-session";
import { FluxStream } from "../../src/lib/stt/flux";
import { frameUlaw, synthesizeUlawStream, ttsConfigured } from "../../src/lib/messaging/tts";
import {
  agentTurn,
  endCall,
  openingTurn,
  type VoiceTurnFn,
} from "../../src/features/voice/turn";

// Voice-relay WS service (TASK-072/073, FR-020). The always-on process that
// hosts Twilio Media Streams — Next.js serverless can't hold a long-lived
// bidirectional WebSocket (architecture note: src/lib/messaging/voice.ts).
// Run: `npm run voice:relay` (env: PORT, default 8081); point
// VOICE_STREAM_URL (wss://…/stream) at it.
//
// The loop per call:  Twilio audio → Flux STT → (utterance end) → turn fn
// → ElevenLabs TTS (μ-law 8k, streamed) → Twilio. A new utterance while the
// reply is still playing sends a `clear` frame first (barge-in). The turn
// fn is the seam: echoTurn today (TASK-073's verify), the reception voice
// agent with TASK-074.

const port = Number(process.env.PORT ?? 8081);
// agentTurn calls the Next app's /api/voice/turn (TASK-074); without
// VOICE_TURN_URL/VOICE_RELAY_SECRET it falls back to the echo prototype.
const turnFn: VoiceTurnFn = agentTurn;

const wss = new WebSocketServer({ port, path: "/stream" });

wss.on("connection", (ws: WebSocket) => {
  let flux: FluxStream | null = null;
  let callCtx: StreamStart | null = null;
  let speaking = false;
  let turnSeq = 0; // stale replies (superseded by a newer turn) are dropped

  const session = new StreamSession({
    onStart: (start) => {
      callCtx = start;
      // IDs only — the caller's words/audio never hit a log.
      console.log(
        `[voice-relay] stream ${start.streamSid} start — call ${start.callSid}, practice ${start.practiceId}`,
      );
      try {
        flux = new FluxStream({
          onTurn: (transcript) => void handleTurn(transcript),
          onError: (err) => console.error("[voice-relay] stt error:", err.message),
        });
      } catch (err) {
        console.error(
          "[voice-relay] STT unavailable:",
          err instanceof Error ? err.message : err,
        );
      }
      // Mandatory self-identification BEFORE any caller words are processed
      // (FR-016 voice form): speak the opening line at call start.
      void (async () => {
        try {
          const opening = await openingTurn({
            practiceId: start.practiceId,
            callSid: start.callSid,
            callerPhone: start.callerPhone,
          });
          if (opening && ttsConfigured()) {
            speaking = true;
            await synthesizeUlawStream(opening, (chunk) => {
              for (const frame of frameUlaw(chunk)) {
                const msg = session.outboundMediaFrame(frame);
                if (msg) ws.send(msg);
              }
            });
            speaking = false;
          }
        } catch (err) {
          console.error(
            "[voice-relay] opening line failed:",
            err instanceof Error ? err.message : err,
          );
        }
      })();
    },
    onAudio: (chunk) => flux?.send(chunk),
    onStop: () => {
      flux?.close();
      if (callCtx) endCall(callCtx.callSid);
      console.log("[voice-relay] stream stopped");
      ws.close();
    },
  });

  async function handleTurn(transcript: string): Promise<void> {
    if (!callCtx) return;
    const seq = ++turnSeq;
    if (speaking) {
      // Barge-in: the caller spoke over the reply — cut it.
      const clear = session.clearFrame();
      if (clear) ws.send(clear);
    }
    try {
      const reply = await turnFn(transcript, {
        practiceId: callCtx.practiceId,
        callSid: callCtx.callSid,
        callerPhone: callCtx.callerPhone,
      });
      if (!reply || seq !== turnSeq || !ttsConfigured()) return;
      speaking = true;
      await synthesizeUlawStream(reply, (chunk) => {
        if (seq !== turnSeq) return; // superseded mid-stream — stop sending
        for (const frame of frameUlaw(chunk)) {
          const msg = session.outboundMediaFrame(frame);
          if (msg) ws.send(msg);
        }
      });
    } catch (err) {
      console.error(
        "[voice-relay] turn failed:",
        err instanceof Error ? err.message : err,
      );
    } finally {
      if (seq === turnSeq) speaking = false;
    }
  }

  ws.on("message", (data) => session.handleMessage(String(data)));
  ws.on("error", (err) => console.error("[voice-relay] ws error:", err.message));
  ws.on("close", () => flux?.close());
});

console.log(`[voice-relay] listening on :${port}/stream`);
