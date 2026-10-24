import type { CommitResult } from "@/features/reception/server/staging";

// What follows a committed action (#53). The WhatsApp «programarea … a fost
// confirmată» is a BOOKING artefact: after a cancellation or a reschedule it
// would tell the patient the opposite of what just happened. Both commit
// paths (the model's commit_action and the code-decided «da») ask here.

export function sendsBookingConfirmation(result: CommitResult): boolean {
  return result.ok && result.kind === "booking" && result.appointmentId !== null;
}
