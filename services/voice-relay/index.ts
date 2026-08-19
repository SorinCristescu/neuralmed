import { WebSocketServer, type WebSocket } from "ws";

import { StreamSession, type StreamStart } from "../../src/features/voice/stream-session";
import { ScribeStream } from "../../src/lib/stt/scribe-realtime";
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
// The loop per call:  Twilio audio → ElevenLabs Scribe STT → (utterance
// committed) → turn fn → ElevenLabs TTS (μ-law 8k, streamed) → Twilio. A new
// utterance while the reply is still playing sends a `clear` frame first
// (barge-in). The turn fn is the seam: echoTurn without relay config, the
// reception voice agent with it.
//
// The opening turn also carries the practice's reception voice, which is
// cached for the call — the relay holds no DB access of its own.

const port = Number(process.env.PORT ?? 8081);
// agentTurn calls the Next app's /api/voice/turn (TASK-074); without
// VOICE_TURN_URL/VOICE_RELAY_SECRET it falls back to the echo prototype.
const turnFn: VoiceTurnFn = agentTurn;

const wss = new WebSocketServer({ port, path: "/stream" });

wss.on("connection", (ws: WebSocket) => {
  let stt: ScribeStream | null = null;
  let callCtx: StreamStart | null = null;
  let speaking = false;
  let turnSeq = 0; // stale replies (superseded by a newer turn) are dropped
  let voiceId: string | null = null; // practice reception voice, set on open

  const session = new StreamSession({
    onStart: (start) => {
      callCtx = start;
      // IDs only — the caller's words/audio never hit a log.
      console.log(
        `[voice-relay] stream ${start.streamSid} start — call ${start.callSid}, practice ${start.practiceId}`,
      );
      try {
        stt = new ScribeStream({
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
          voiceId = opening.voiceId;
          // Counts only, never words: the relay could previously finish a call
          // having spoken nothing and log exactly the same two lines as a
          // healthy one, which made "caller heard silence" undiagnosable.
          if (!opening.reply) {
            console.warn("[voice-relay] opening: turn returned no reply");
          } else if (!ttsConfigured()) {
            console.warn("[voice-relay] opening: TTS not configured — silent call");
          } else {
            speaking = true;
            const t0 = Date.now();
            let frames = 0;
            let firstFrameMs: number | null = null;
            await synthesizeUlawStream(
              opening.reply,
              (chunk) => {
                for (const frame of frameUlaw(chunk)) {
                  const msg = session.outboundMediaFrame(frame);
                  if (msg) {
                    if (ws.readyState !== ws.OPEN) return;
                    ws.send(msg);
                    firstFrameMs ??= Date.now() - t0;
                    frames++;
                  }
                }
              },
              fetch,
              voiceId,
            );
            console.log(
              `[voice-relay] opening spoken — ${frames} frames, first at ${firstFrameMs}ms, total ${Date.now() - t0}ms, ws=${ws.readyState}`,
            );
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
    onAudio: (chunk) => stt?.send(chunk),
    onStop: () => {
      stt?.close();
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
      await synthesizeUlawStream(
        reply,
        (chunk) => {
          if (seq !== turnSeq) return; // superseded mid-stream — stop sending
          for (const frame of frameUlaw(chunk)) {
            const msg = session.outboundMediaFrame(frame);
            if (msg) ws.send(msg);
          }
        },
        fetch,
        voiceId,
      );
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
  ws.on("close", () => stt?.close());
});

console.log(`[voice-relay] listening on :${port}/stream`);
