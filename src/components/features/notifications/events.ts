// One client island tells another that the notifications changed, so the
// bell's number follows at once (mirrors dispatchScribeRecording in
// assistant/wake/coordinator.ts).
export const NOTIFICATIONS_CHANGED_EVENT = "nm:notifications-changed";

export function dispatchNotificationsChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(NOTIFICATIONS_CHANGED_EVENT));
}
