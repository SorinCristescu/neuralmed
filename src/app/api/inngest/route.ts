import { serve } from "inngest/next";

import { inngest } from "@/inngest/client";
import { draftFormFromUpload } from "@/inngest/draft-form-from-upload";
import { heartbeat } from "@/inngest/heartbeat";
import { processVisitRecording } from "@/inngest/process-visit-recording";
import { sendReminders } from "@/inngest/send-reminders";
import { checkMedicinesStaleness } from "@/inngest/check-medicines-staleness";
import { syncAnmdmr } from "@/inngest/sync-anmdmr";
import { syncCanamed } from "@/inngest/sync-canamed";
import { syncCnas } from "@/inngest/sync-cnas";
import { syncRcp } from "@/inngest/sync-rcp";

// Inngest serve endpoint. Requests are verified with INNGEST_SIGNING_KEY in
// non-dev environments; every function file under src/inngest registers here.
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    heartbeat,
    draftFormFromUpload,
    processVisitRecording,
    sendReminders,
    syncAnmdmr,
    syncCanamed,
    syncCnas,
    syncRcp,
    checkMedicinesStaleness,
  ],
});
