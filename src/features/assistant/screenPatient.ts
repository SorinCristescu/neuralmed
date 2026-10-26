// "Acest pacient" (ticket #97, spec #67): on a patient's record, the patient
// on the screen is the one the doctor means when they name nobody. The id is
// read on the server from the page's route; access is checked before use
// (agent.ts, ownPatient) — a path is never trusted on its own. Pure, no DB.

const PATIENT_ROUTE =
  /^\/patients\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i;

/** The patient's id on a record page (/patients/<id>…), or null. */
export function patientIdFromPath(path: string): string | null {
  return PATIENT_ROUTE.exec(path)?.[1]?.toLowerCase() ?? null;
}

// The tools that act on one patient (read and propose).
const PATIENT_TOOLS = new Set([
  "getPatientAppointments",
  "getPatientLabs",
  "getPatientSummary",
  "getPatientHistory",
  "getPatientMedication",
  "getPatientAllergies",
  "getPatientDiagnoses",
  "getPatientDocuments",
  "getPatientFormAnswers",
  "proposeBooking",
  "proposeReschedule",
  "proposeCancellation",
]);

/**
 * A patient tool's input with the screen's patient when the model named
 * none (no patientId, name or patientName). A patient the model named stays.
 */
export function withScreenPatient(
  tool: string,
  input: Record<string, unknown>,
  screenPatientId: string | null,
): Record<string, unknown> {
  if (!screenPatientId || !PATIENT_TOOLS.has(tool)) return input;
  const named = [input.patientId, input.name, input.patientName].some(
    (v) => typeof v === "string" && v.trim() !== "",
  );
  return named ? input : { ...input, patientId: screenPatientId };
}
