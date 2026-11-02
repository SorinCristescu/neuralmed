import { describe, expect, it } from "vitest";

import {
  appointmentStatusFor,
  buildJournal,
  canMarkPatientAbsent,
  journalLines,
} from "@/features/telemedicine/outcome";

// After the call (#256, T7): how a Teleconsultație ends, what the Fișa
// records (HG 1133 art. 10), and when the doctor may say the patient did not
// come (Q-B10).

const startsAt = new Date("2026-11-06T07:40:00Z"); // 09:40 in Bucharest
const at = (iso: string) => new Date(iso);

describe("canMarkPatientAbsent", () => {
  it("opens 10 minutes after the start, while nobody was let in", () => {
    expect(canMarkPatientAbsent({ startsAt, admittedAt: null }, at("2026-11-06T07:49:59Z"))).toBe(false);
    expect(canMarkPatientAbsent({ startsAt, admittedAt: null }, at("2026-11-06T07:50:00Z"))).toBe(true);
    expect(canMarkPatientAbsent({ startsAt, admittedAt: at("2026-11-06T07:41:00Z") }, at("2026-11-06T07:55:00Z"))).toBe(false);
  });
});

describe("appointmentStatusFor", () => {
  it("keeps the calendar's meaning: held, not held by the patient, not held by the cabinet", () => {
    expect(appointmentStatusFor("completed")).toBe("completed");
    expect(appointmentStatusFor("converted")).toBe("completed");
    expect(appointmentStatusFor("patient_absent")).toBe("no_show");
    expect(appointmentStatusFor("technical")).toBe("cancelled");
    expect(appointmentStatusFor("doctor_absent")).toBe("cancelled");
  });
});

describe("the journal", () => {
  const journal = buildJournal({
    provider: "whereby",
    admittedAt: at("2026-11-06T07:46:00Z"),
    doctorJoinedAt: at("2026-11-06T07:44:00Z"),
    endedAt: at("2026-11-06T08:01:00Z"),
    physicianName: "Dr. Elena Ionescu",
    patientName: "Ana Dumitrescu",
    identityVerifiedAt: at("2026-11-06T07:47:00Z"),
    documents: [{ id: "d1", title: "Rețetă nr. 0412" }],
    incidents: [
      { at: "2026-11-06T07:52:00Z", kind: "reconnecting", side: "patient" },
      { at: "2026-11-06T07:52:08Z", kind: "reconnected", side: "patient" },
    ],
    reason: null,
  });

  it("says what art. 10 asks for, in the Fișa's words", () => {
    expect(journalLines(journal)).toEqual([
      { label: "Canal", value: "Video (Whereby), din portal" },
      { label: "Interval", value: "6 noiembrie 2026, 09:46 – 10:01" },
      { label: "Participanți", value: "Dr. Elena Ionescu; Ana Dumitrescu (identitate verificată 09:47)" },
      { label: "Documente", value: "Rețetă nr. 0412" },
      { label: "Incidente", value: "Reconectare 09:52 (pacient); legătură refăcută 09:52 (pacient)" },
    ]);
  });

  it("says «niciunul» rather than leaving a line empty, and keeps the reason", () => {
    const quiet = buildJournal({
      provider: "simulated",
      admittedAt: null,
      doctorJoinedAt: at("2026-11-06T07:44:00Z"),
      endedAt: at("2026-11-06T07:51:00Z"),
      physicianName: "Dr. Elena Ionescu",
      patientName: "Ana Dumitrescu",
      identityVerifiedAt: null,
      documents: [],
      incidents: [],
      reason: "Necesită examinare fizică",
    });
    expect(journalLines(quiet)).toEqual([
      { label: "Canal", value: "Video (simulat, demo), din portal" },
      { label: "Interval", value: "6 noiembrie 2026, 09:44 – 09:51" },
      { label: "Participanți", value: "Dr. Elena Ionescu; Ana Dumitrescu (identitate neverificată)" },
      { label: "Documente", value: "niciunul" },
      { label: "Incidente", value: "niciunul" },
      { label: "Motiv", value: "Necesită examinare fizică" },
    ]);
  });
});
