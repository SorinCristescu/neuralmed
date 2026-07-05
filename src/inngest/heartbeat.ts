import { inngest } from "./client";

// Proves both trigger paths work end to end (TASK-011): a daily cron and a
// manual event. Emits a single log line — no external calls, no payload
// data beyond the trigger timestamp.
export const heartbeat = inngest.createFunction(
  {
    id: "heartbeat",
    triggers: [{ cron: "0 6 * * *" }, { event: "ops/heartbeat" }],
  },
  async ({ event, step }) => {
    const beatAt = await step.run("beat", async () => {
      const at = new Date().toISOString();
      console.log(`[inngest] heartbeat at ${at} (trigger: ${event.name})`);
      return at;
    });
    return { ok: true, beatAt };
  },
);
