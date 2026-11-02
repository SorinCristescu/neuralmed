import { serve } from "inngest/next";

import { inngest } from "@/inngest/client";
import { DEMO_FUNCTION_IDS, DEMO_ONLY_FUNCTION_IDS } from "@/inngest/demo-functions";
import { demoReset } from "@/inngest/demo-reset";
import { draftFormFromUpload } from "@/inngest/draft-form-from-upload";
import { generateVisitSummary } from "@/inngest/generate-visit-summary";
import { monthlyReport } from "@/inngest/monthly-report";
import { heartbeat } from "@/inngest/heartbeat";
import { processVisitRecording } from "@/inngest/process-visit-recording";
import { sendReminders } from "@/inngest/send-reminders";
import { sendTeleconsultReminders } from "@/inngest/send-teleconsult-reminders";
import { markTeleconsultDoctorAbsentFn } from "@/inngest/mark-teleconsult-doctor-absent";
import { sweepStuckVisits } from "@/inngest/sweep-stuck-visits";
import { markNoShowsFn } from "@/inngest/mark-no-shows";
import { recallInactivePatients } from "@/inngest/recall-inactive-patients";
import { reconcileReceptionNumbersFn } from "@/inngest/reconcile-reception-numbers";
import { platformRollup } from "@/inngest/platform-rollup";
import { sendInvitations } from "@/inngest/send-invitations";
import { checkMedicinesStaleness } from "@/inngest/check-medicines-staleness";
import { syncAnmdmr } from "@/inngest/sync-anmdmr";
import { syncRcp } from "@/inngest/sync-rcp";
import { syncLabSynevo, syncLabMedlife } from "@/inngest/sync-lab";
import { extractLabDocument } from "@/inngest/extract-lab-document";
import { signingCredentialExpiry } from "@/inngest/signing-credential-expiry";
import { runWorkflow } from "@/inngest/run-workflow";
import { workflowScheduler } from "@/inngest/workflow-scheduler";
import { workflowDispatch } from "@/inngest/workflow-dispatch";
import { demoAccessExpiry } from "@/inngest/demo-access-expiry";
import { expireTemporaryAdminsJob } from "@/inngest/expire-temporary-admins";
import { ensurePatientAccountFn } from "@/inngest/ensure-patient-account";
import { announceRecordNewsFn } from "@/inngest/announce-record-news";
import { classifyFollowupResponseFn } from "@/inngest/classify-followup-response";
import { sendFollowups } from "@/inngest/send-followups";
import { supportRetention } from "@/inngest/support-retention";

// Inngest serve endpoint. Requests are verified with INNGEST_SIGNING_KEY in
// non-dev environments; every function file under src/inngest registers here.
const ALL_FUNCTIONS = [
    demoReset,
    heartbeat,
    draftFormFromUpload,
    generateVisitSummary,
    processVisitRecording,
    sweepStuckVisits,
    markNoShowsFn,
    recallInactivePatients,
    platformRollup,
    sendReminders,
    sendTeleconsultReminders,
    markTeleconsultDoctorAbsentFn,
    sendInvitations,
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
    workflowDispatch,
    demoAccessExpiry,
    expireTemporaryAdminsJob,
    ensurePatientAccountFn,
    announceRecordNewsFn,
    sendFollowups,
    classifyFollowupResponseFn,
    supportRetention,
  ];


// Demo deployment: only DEMO_FUNCTION_IDS run (src/inngest/demo-functions.ts).
const functions =
  process.env.DEMO_MODE === "1"
    ? ALL_FUNCTIONS.filter((f) => DEMO_FUNCTION_IDS.includes(f.id()))
    : ALL_FUNCTIONS.filter((f) => !DEMO_ONLY_FUNCTION_IDS.includes(f.id()));

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions,
});
