import { Inngest } from "inngest";

// Async job runner. Everything touching the PHI gate runs here, never
// inside an HTTP request (PRD § Technical Architecture).
//
// PAYLOAD CONVENTION — NON-NEGOTIABLE: event payloads carry IDs ONLY
// (practice_id, visit_id, patient_ref…), never PHI, never free text.
// Inngest is an external service; PHI stays in tier2 and is loaded inside
// the function via the session context helper.
export const inngest = new Inngest({ id: "neuralmed" });
