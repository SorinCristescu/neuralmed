import { Inngest } from "inngest";

// Async job runner. Everything touching the PHI gate runs here, never
// inside an HTTP request (PRD § Technical Architecture).
//
// PAYLOAD CONVENTION — NON-NEGOTIABLE: event payloads carry IDs ONLY
// (practice_id, visit_id, patient_ref…), never PHI, never free text.
// Inngest is an external service; PHI stays in tier2 and is loaded inside
// the function via the session context helper.
//
// The demo deployment registers as its own app, so syncing it can never
// replace production's function list (docs/plans/cabinet-demo.md).
export const INNGEST_APP_ID = process.env.DEMO_MODE === "1" ? "neuralmed-demo" : "neuralmed";
export const inngest = new Inngest({ id: INNGEST_APP_ID });
