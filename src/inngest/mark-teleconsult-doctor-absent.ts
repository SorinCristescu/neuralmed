import { markDoctorAbsent } from "@/features/telemedicine/server/doctor-absent";

import { inngest } from "./client";

// Every 5 minutes: a Teleconsultație whose doctor is not in the call 15
// minutes after the start ends as «Medicul nu a intrat» (#256).
export const markTeleconsultDoctorAbsentFn = inngest.createFunction(
  { id: "mark-teleconsult-doctor-absent", triggers: [{ cron: "*/5 * * * *" }] },
  async ({ step }) => {
    const marked = await step.run("mark", () => markDoctorAbsent());
    return { ok: true, marked: marked.length };
  },
);
