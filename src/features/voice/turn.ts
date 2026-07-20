// Voice turn seam (TASK-073). The relay calls this with each recognized
// utterance; the reply text goes to TTS. TASK-073 ships the ECHO prototype
// (proves the STT → reply → TTS loop end-to-end on a real call); TASK-074
// replaces the body with the reception agent (same tools, voice prompts).

export type VoiceTurnContext = {
  practiceId: string;
  callSid: string;
  callerPhone: string;
};

export type VoiceTurnFn = (
  transcript: string,
  ctx: VoiceTurnContext,
) => Promise<string | null>; // null → say nothing this turn

export const echoTurn: VoiceTurnFn = async (transcript) =>
  `Ați spus: ${transcript}`;
