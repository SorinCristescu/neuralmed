import type { AssistantConfig } from "@/features/assistant/server/config";

// The launcher (shell island, outside the page column) reads the assistant
// config once on mount. Saving the settings form announces the new config so
// the button's tooltip and the panel greeting use the new name at once,
// without a reload.

const EVENT = "nm:assistant-config-saved";

export function announceAssistantConfig(config: AssistantConfig): void {
  window.dispatchEvent(new CustomEvent<AssistantConfig>(EVENT, { detail: config }));
}

export function onAssistantConfig(
  listener: (config: AssistantConfig) => void,
): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<AssistantConfig>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
