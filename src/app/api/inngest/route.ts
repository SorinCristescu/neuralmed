import { serve } from "inngest/next";

import { inngest } from "@/inngest/client";
import { draftFormFromUpload } from "@/inngest/draft-form-from-upload";
import { generateVisitSummary } from "@/inngest/generate-visit-summary";
import { classifyFollowupResponseFn } from "@/inngest/classify-followup-response";
import { generateInvoices } from "@/inngest/generate-invoices";
import { monthlyReport } from "@/inngest/monthly-report";
import { heartbeat } from "@/inngest/heartbeat";
import { processVisitRecording } from "@/inngest/process-visit-recording";
import { sendReminders } from "@/inngest/send-reminders";
import { sweepStuckVisits } from "@/inngest/sweep-stuck-visits";
import { markNoShowsFn } from "@/inngest/mark-no-shows";
import { recallInactivePatients } from "@/inngest/recall-inactive-patients";
import { reconcileReceptionNumbersFn } from "@/inngest/reconcile-reception-numbers";
import { platformRollup } from "@/inngest/platform-rollup";
import { sendFollowups } from "@/inngest/send-followups";
import { sendInvitations } from "@/inngest/send-invitations";
import { checkMedicinesStaleness } from "@/inngest/check-medicines-staleness";
import { syncAnmdmr } from "@/inngest/sync-anmdmr";
import { syncRcp } from "@/inngest/sync-rcp";
import { syncLabSynevo, syncLabMedlife } from "@/inngest/sync-lab";
import { extractLabDocument } from "@/inngest/extract-lab-document";
import { signingCredentialExpiry } from "@/inngest/signing-credential-expiry";
import { runWorkflow } from "@/inngest/run-workflow";
import { workflowScheduler } from "@/inngest/workflow-scheduler";

// Inngest serve endpoint. Requests are verified with INNGEST_SIGNING_KEY in
// non-dev environments; every function file under src/inngest registers here.
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    heartbeat,
    draftFormFromUpload,
    generateVisitSummary,
    processVisitRecording,
    sweepStuckVisits,
    markNoShowsFn,
    recallInactivePatients,
    platformRollup,
    sendReminders,
    sendFollowups,
    sendInvitations,
    classifyFollowupResponseFn,
    generateInvoices,
    monthlyReport,
    syncAnmdmr,
    syncRcp,
    syncLabSynevo,
    syncLabMedlife,
    checkMedicinesStaleness,
    reconcileReceptionNumbersFn,
    extractLabDocument,
    signingCredentialExpiry,
    runWorkflow,
    workflowScheduler,
  ],
});
