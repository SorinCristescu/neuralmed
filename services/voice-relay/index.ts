import { createServer } from "node:http";

import { WebSocketServer, type WebSocket } from "ws";

import { StreamSession, type StreamStart } from "../../src/features/voice/stream-session";
import {
  FILLER_WAIT,
  SILENCE_GOODBYE,
  SILENCE_PROMPT,
  fillerForTurn,
  settlesWithin,
  STILL_WAITING_AFTER_MS,
} from "@/lib/voice/filler-ro";
import { ScribeStream } from "../../src/lib/stt/scribe-realtime";
import { splitSpeech, synthesizeUlawStream, ttsConfigured, UlawFramer } from "../../src/lib/messaging/tts";
import { authorizeStreamRequest } from "../../src/lib/messaging/voice";
import {
  heardPortion,
  isBackchannel,
  isReadBackQuestion,
  shouldCutOnPartial,
} from "../../src/features/voice/bargeIn";
import {
  agentTurn,
  endCall,
  openingTurn,
  reportInterrupted,
  transferCall,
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

// Plain HTTP server underneath the WS upgrade so the relay has a health
// endpoint for the host's checks (spec §20). /healthz reports live call count.
const httpServer = createServer((req, res) => {
  if (req.url === "/healthz") {
    res.writeHead(draining ? 503 : 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: !draining, calls: wss.clients.size }));
    return;
  }
  res.writeHead(404);
  res.end();
});
// The relay is reachable from the public internet (Twilio must reach it), so
// the upgrade is gated on the shared secret the app puts in the stream URL —
// otherwise anyone who finds the hostname can open a stream and spend the
// practice's STT/TTS/model budget. Fails closed when VOICE_STREAM_SECRET is
// unset: refusing calls is recoverable, an open relay is not.
// No `path` option: ws matches it exactly, and the secret is the path segment
// after /stream (authorizeStreamRequest checks both).
const wss = new WebSocketServer({
  server: httpServer,
  verifyClient: ({ req }, done) => {
    if (authorizeStreamRequest(req.url)) return done(true);
    console.warn("[voice-relay] refused stream upgrade: bad or missing secret");
    done(false, 401, "Unauthorized");
  },
});
if (!process.env.VOICE_STREAM_SECRET) {
  console.error(
    "[voice-relay] VOICE_STREAM_SECRET is not set — every stream will be refused. " +
      "Set the same value in the app env so it can sign the stream URL.",
  );
}
httpServer.listen(port);

// Graceful drain (spec §20): a deploy must not cut live calls mid-sentence.
// SIGTERM stops accepting new streams, lets active calls finish, then exits;
// a hard cap bounds how long a stuck call can hold the old process.
let draining = false;
const DRAIN_MAX_MS = 5 * 60_000;
function drain(signal: string): void {
  if (draining) return;
  draining = true;
  console.log(`[voice-relay] ${signal}: draining ${wss.clients.size} call(s)`);
  httpServer.close();
  const poll = setInterval(() => {
    if (wss.clients.size === 0) {
      clearInterval(poll);
      process.exit(0);
    }
  }, 1000);
  setTimeout(() => {
    console.warn("[voice-relay] drain timeout — closing remaining calls");
    for (const client of wss.clients) client.close();
    setTimeout(() => process.exit(0), 1000);
  }, DRAIN_MAX_MS).unref();
}
process.on("SIGTERM", () => drain("SIGTERM"));
process.on("SIGINT", () => drain("SIGINT"));

wss.on("connection", (ws: WebSocket) => {
  if (draining) {
    // New call during a drain: refuse before any audio flows — Twilio ends
    // the call and the caller retries against the new instance.
    ws.close();
    return;
  }
  let stt: ScribeStream | null = null;
  let callCtx: StreamStart | null = null;
  let speaking = false;
  let turnSeq = 0; // stale replies (superseded by a newer turn) are dropped
  let lastReply: string | null = null; // what the agent said last — the filler
                                       // rules read the pending read-back off it
  let voiceId: string | null = null; // practice reception voice, set on open
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  let silencePrompted = false; // one "mai sunteți acolo?" per quiet stretch
  let closing = false;

  // How long a caller may say nothing before the agent checks, and before it
  // gives the line back. A call held open on dead air bills the cabinet and
  // occupies the number; a caller who set the phone down never hangs up.
  const SILENCE_PROMPT_MS = 7_000;
  const SILENCE_END_MS = 8_000; // after the prompt — ~15s of quiet in total

  // μ-law 8kHz: exactly 8000 bytes per second of audio.
  const playbackMs = (bytes: number) => Math.ceil((bytes / 8000) * 1000);

  // When Twilio will have finished PLAYING everything queued so far.
  //
  // ⚠️ Sending is not hearing. The relay streams a 10-second greeting to Twilio
  // in about 600ms and Twilio plays it out at real time, so a silence timer
  // started when the last frame was *sent* fires while the caller is still
  // listening — the first live test asked "mai sunteți acolo?" 8.8s in, over a
  // greeting that plays until 11.2s. Every wait is measured from this instead.
  let speechEndsAt = 0;
  const remainingSpeechMs = () => Math.max(0, speechEndsAt - Date.now());

  /**
   * Synthesize and stream one line to Twilio. Returns what was actually sent,
   * which is both the instrumentation and the only way to know how long the
   * audio will play — needed before hanging up on the goodbye.
   *
   * `seq` (when given) drops frames for a turn the caller has already talked
   * over: the reply is stale the moment a newer utterance starts.
   */
  async function say(
    text: string,
    seq?: number,
    opts: { reply?: boolean; protectedLine?: boolean } = {},
  ): Promise<{ frames: number; bytes: number; firstMs: number | null }> {
    const t0 = Date.now();
    // What is playing, for barge-in: a protected line is never cut, and a cut
    // reply reports the words that were actually heard. ~70 ms per character
    // until the real length is known.
    const startedAt = Math.max(t0, speechEndsAt);
    const current = {
      text,
      startedAt,
      endsAt: startedAt + text.length * 70,
      reply: opts.reply === true,
      protectedLine: opts.protectedLine === true,
    };
    line = current;
    let frames = 0;
    let bytes = 0;
    let firstMs: number | null = null;
    const stale = () => (seq !== undefined && seq !== turnSeq) || ws.readyState !== ws.OPEN;
    const send = (out: Buffer[]) => {
      if (stale()) return;
      for (const frame of out) {
        const msg = session.outboundMediaFrame(frame);
        if (!msg) continue;
        ws.send(msg);
        firstMs ??= Date.now() - t0;
        frames++;
        bytes += frame.length;
      }
    };
    // A long line goes sentence by sentence (splitSpeech), each its own
    // synthesis, and the audio leaves in whole 20 ms frames across all of
    // them (UlawFramer): only the line's very last frame may be short. A turn
    // the caller talked over stops before the next sentence is synthesized.
    const framer = new UlawFramer();
    for (const part of splitSpeech(text)) {
      if (stale()) break;
      await synthesizeUlawStream(part, (chunk) => send(framer.push(chunk)), fetch, voiceId);
    }
    send(framer.flush());
    // Queued audio plays back to back, so a new line starts where the last one
    // ends — unless that moment has already passed.
    speechEndsAt = Math.max(Date.now(), speechEndsAt) + playbackMs(bytes);
    current.endsAt = speechEndsAt;
    return { frames, bytes, firstMs };
  }

  // ── Barge-in ───────────────────────────────────────────────────────────
  // The line on air (or last on air), and the report of a cut reply that the
  // next agent turn must wait for (so the record shows what was heard).
  let line: { text: string; startedAt: number; endsAt: number; reply: boolean; protectedLine: boolean } | null = null;
  let pendingInterrupt: Promise<void> | null = null;
  const onAir = () => line !== null && Date.now() < line.endsAt;
  const protectedOnAir = () => onAir() && line!.protectedLine;

  // Stop talking now: Twilio drops its buffer, frames still being
  // synthesized for the old turn are discarded (turnSeq moves on), and a cut
  // reply is reported with only the words the caller heard.
  function cutPlayback(): void {
    const clear = session.clearFrame();
    if (clear) ws.send(clear);
    const now = Date.now();
    const cut = line;
    if (cut && cut.reply && now < cut.endsAt && callCtx) {
      const fraction = (now - cut.startedAt) / Math.max(1, cut.endsAt - cut.startedAt);
      const heard = heardPortion(cut.text, fraction);
      const ctx = callCtx;
      pendingInterrupt = reportInterrupted(
        { practiceId: ctx.practiceId, callSid: ctx.callSid, callerPhone: ctx.callerPhone },
        heard,
      ).catch(() => undefined);
    }
    line = null;
    speechEndsAt = now;
    turnSeq++;
    speaking = false;
  }

  // Real words in the PARTIAL transcript stop the receptionist at once,
  // instead of after the caller's whole sentence; listening sounds do not.
  function onPartial(partial: string): void {
    if (closing || !onAir()) return;
    if (shouldCutOnPartial(partial, { protectedLine: protectedOnAir() })) cutPlayback();
  }

  const clearSilence = () => {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = null;
  };

  const armSilence = () => {
    clearSilence();
    if (closing || !ttsConfigured()) return;
    // Count the quiet from when the caller has actually HEARD everything.
    silenceTimer = setTimeout(
      () => void onSilence(),
      remainingSpeechMs() + (silencePrompted ? SILENCE_END_MS : SILENCE_PROMPT_MS),
    );
  };

  async function onSilence(): Promise<void> {
    // Never talk over ourselves: if a reply is still playing the caller has
    // not had their turn yet, so the clock restarts instead.
    if (closing || speaking) {
      armSilence();
      return;
    }
    if (!silencePrompted) {
      silencePrompted = true;
      speaking = true;
      try {
        await say(SILENCE_PROMPT);
      } catch (err) {
        console.error("[voice-relay] silence prompt failed:", (err as Error).message);
      } finally {
        speaking = false;
      }
      armSilence();
      return;
    }
    // Still nothing. Say goodbye and give the line back.
    closing = true;
    clearSilence();
    try {
      await say(SILENCE_GOODBYE, undefined, { protectedLine: true });
    } catch (err) {
      console.error("[voice-relay] goodbye failed:", (err as Error).message);
    }
    // Closing the socket ends <Connect><Stream>, and with no TwiML after it
    // the CALL ends — so everything queued has to finish playing first or the
    // caller hears half a word and a click.
    const wait = remainingSpeechMs() + 500;
    console.log(`[voice-relay] closing on silence in ${wait}ms`);
    setTimeout(() => ws.close(), wait);
  }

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
          onPartial: (partial) => onPartial(partial),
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
          const opening = await openingTurn(
            {
              practiceId: start.practiceId,
              callSid: start.callSid,
              callerPhone: start.callerPhone,
            },
            { resume: start.resume === true },
          );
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
            // The AI disclosure is heard in full (never cut by barge-in).
            const sent = await say(opening.reply, undefined, { reply: true, protectedLine: true });
            console.log(
              `[voice-relay] opening spoken — ${sent.frames} frames, first at ${sent.firstMs}ms, total ${Date.now() - t0}ms, ws=${ws.readyState}`,
            );
            lastReply = opening.reply;
            speaking = false;
            // The floor is the caller's now — start counting quiet.
            armSilence();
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
      closing = true;
      clearSilence();
      stt?.close();
      if (callCtx) endCall(callCtx);
      console.log("[voice-relay] stream stopped");
      ws.close();
    },
  });

  async function handleTurn(transcript: string): Promise<void> {
    if (!callCtx || closing) return;
    // "mhm", "da, da" while the receptionist is talking are listening sounds,
    // not a turn — unless it is a "da" answering a read-back.
    if (onAir() && isBackchannel(transcript) && !isReadBackQuestion(line?.text ?? lastReply)) return;
    // The caller spoke: the quiet stretch is over and the next one starts fresh.
    clearSilence();
    silencePrompted = false;
    // Barge-in: real speech over the reply cuts it (if the partial transcript
    // has not already). A protected line plays on; the answer queues after it.
    if (onAir() && !protectedOnAir()) cutPlayback();
    const seq = ++turnSeq;
    // The record of a cut reply must be fixed before the agent reads it.
    if (pendingInterrupt) {
      await pendingInterrupt;
      pendingInterrupt = null;
    }
    try {
      // Start the agent FIRST, then talk over the wait. Awaiting the filler
      // before dispatching would add its own latency to the very silence it
      // exists to fill.
      let settled = false;
      const turnStarted = Date.now();
      const pending = turnFn(transcript, {
        practiceId: callCtx.practiceId,
        callSid: callCtx.callSid,
        callerPhone: callCtx.callerPhone,
      }).then(
        (r) => {
          settled = true;
          return r;
        },
        (e) => {
          settled = true;
          throw e;
        },
      );
      // A rejection is handled below at the await; this keeps node from seeing
      // an unhandled rejection while the filler plays.
      pending.catch(() => undefined);

      const filler = fillerForTurn({ transcript, lastReply });
      if (filler && ttsConfigured()) {
        speaking = true;
        await say(filler, seq);
      }

      // The filler is ~1.5s of speech; a turn that chains list_slots and
      // stage_booking can run longer, and the silence returns before the
      // answer does. Exactly ONE extra line, never a loop: two "un moment" in
      // a row is what a stalling machine sounds like, and callers heard it on
      // every booking turn. Past this the line stays quiet.
      // Only for a turn still running STILL_WAITING_AFTER_MS after the caller
      // stopped — not the instant it starts.
      if (!settled && seq === turnSeq && ttsConfigured()) {
        const answered = await settlesWithin(pending, STILL_WAITING_AFTER_MS - (Date.now() - turnStarted));
        if (!answered && !settled && seq === turnSeq) {
          speaking = true;
          await say(FILLER_WAIT, seq);
        }
      }

      const result = await pending;
      const reply = result.reply;
      if (!reply || seq !== turnSeq || !ttsConfigured()) return;
      lastReply = reply;
      speaking = true;
      // A goodbye, a transfer announcement or the 112 line is said in full.
      await say(reply, seq, { reply: true, protectedLine: Boolean(result.hangup || result.transfer) });
      if (result.hangup || result.transfer) {
        // The reply is the last thing this socket says. Let it finish
        // playing, then hang up (closing the socket ends <Connect><Stream>
        // and the call) or hand the call to a person (the app redirects the
        // live call; Twilio stops this stream itself).
        closing = true;
        clearSilence();
        const wait = remainingSpeechMs() + (result.transfer ? 300 : 500);
        const ctx = callCtx;
        console.log(`[voice-relay] ${result.transfer ? "transferring" : "hanging up"} in ${wait}ms`);
        setTimeout(() => {
          if (result.transfer && ctx) {
            void transferCall({ practiceId: ctx.practiceId, callSid: ctx.callSid, callerPhone: ctx.callerPhone }).catch(
              (err) => {
                console.error("[voice-relay] transfer failed:", (err as Error).message);
                ws.close();
              },
            );
          } else {
            ws.close();
          }
        }, wait);
      }
    } catch (err) {
      console.error(
        "[voice-relay] turn failed:",
        err instanceof Error ? err.message : err,
      );
    } finally {
      if (seq === turnSeq) {
        speaking = false;
        armSilence();
      }
    }
  }

  ws.on("message", (data) => session.handleMessage(String(data)));
  ws.on("error", (err) => console.error("[voice-relay] ws error:", err.message));
  ws.on("close", () => {
    closing = true;
    clearSilence();
    stt?.close();
  });
});

console.log(`[voice-relay] listening on :${port}/stream`);
