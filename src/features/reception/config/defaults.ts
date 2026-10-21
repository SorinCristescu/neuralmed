import { EMERGENCY_RESPONSE_RO } from "@/features/reception/triage";
import { MODEL_BY_TASK } from "@/lib/ai/types";
import {
  DEFAULT_RECEPTION_TEMPLATE,
  RECEPTION_FALLBACK_RO,
  RECEPTION_HANDOFF_RO,
  renderReceptionTemplate,
} from "@/lib/ai/prompts/reception";
import { VOICE_SYSTEM_ADDENDUM, voiceOpeningLine } from "@/lib/ai/prompts/reception-voice";

import type { ReceptionConfig } from "./schema";

// The receptionist as written in the code. A published config overrides any
// subset of these; Configurare recepție shows them as the starting values.

export const RECEPTION_DECLINE_RO = "Am înțeles, nu am făcut nicio modificare. Vă mai pot ajuta cu ceva?";

export type ResolvedReceptionConfig = {
  basePrompt: string;
  voiceAddendum: string;
  openingLine: string;
  phrases: { fallback: string; handoff: string; emergency: string; decline: string };
  model: string;
  failedTurnsBeforeHandoff: number;
};

export const RECEPTION_CONFIG_DEFAULTS: ResolvedReceptionConfig = {
  basePrompt: DEFAULT_RECEPTION_TEMPLATE,
  voiceAddendum: VOICE_SYSTEM_ADDENDUM,
  openingLine: voiceOpeningLine("{{greetingName}}"),
  phrases: {
    fallback: RECEPTION_FALLBACK_RO,
    handoff: RECEPTION_HANDOFF_RO,
    emergency: EMERGENCY_RESPONSE_RO,
    decline: RECEPTION_DECLINE_RO,
  },
  model: MODEL_BY_TASK.chat,
  failedTurnsBeforeHandoff: 2,
};

/** Overlays a (partial) config on the code defaults. */
export function resolveReceptionConfig(config: ReceptionConfig = {}): ResolvedReceptionConfig {
  const d = RECEPTION_CONFIG_DEFAULTS;
  return {
    basePrompt: config.basePrompt ?? d.basePrompt,
    voiceAddendum: config.voiceAddendum ?? d.voiceAddendum,
    openingLine: config.openingLine ?? d.openingLine,
    phrases: { ...d.phrases, ...(config.phrases ?? {}) },
    model: config.model ?? d.model,
    failedTurnsBeforeHandoff: config.failedTurnsBeforeHandoff ?? d.failedTurnsBeforeHandoff,
  };
}

export function renderOpeningLine(config: ResolvedReceptionConfig, greetingName: string): string {
  return renderReceptionTemplate(config.openingLine, { greetingName });
}
