import { isMinorOn } from "@/features/patients/match";
import { messageSubject } from "@/features/patients/messageSubject";

// Who signs a consent (#46, spec #1 D10). A minor — or anyone recorded with an
// Aparținător — does not consent alone: the Aparținător signs in their name,
// after declaring so, and the consent row records it. An adult signs for
// themselves. Pure: the form, the tablet and the server share it.

export type ConsentSigner =
  | { signedBy: "patient" }
  | {
      signedBy: "guardian";
      /** The Aparținător as recorded; null when the record has no name. */
      name: string | null;
      relation: string | null;
      /** The patient the consent is about. */
      patientName: string;
      minor: boolean;
    };

export type SignerPatient = {
  firstName: string | null;
  fullName: string;
  dateOfBirth: string | Date | null;
  guardian: { name?: string | null; relation?: string | null } | null;
};

export function consentSignerFor(p: SignerPatient, now: Date = new Date()): ConsentSigner {
  // The same rule that makes a message speak to the Aparținător (D10).
  if (messageSubject(p, now) === null) return { signedBy: "patient" };
  const minor = isMinorOn(p.dateOfBirth, now);
  return {
    signedBy: "guardian",
    name: p.guardian?.name?.trim() || null,
    relation: p.guardian?.relation?.trim() || null,
    patientName: p.fullName.trim(),
    minor,
  };
}

/**
 * What the Aparținător ticks before signing; null for the patient. Neutral
 * wording (#49, approved 26 Oct 2026): it reads right for a girl as for a boy
 * — "al lui Ilinca … în numele lui" did not.
 */
export function guardianDeclaration(signer: ConsentSigner): string | null {
  if (signer.signedBy === "patient") return null;
  const relation = signer.relation ? ` (${signer.relation})` : "";
  return (
    `Ca aparținător${relation}, semnez acest consimțământ în numele ${signer.minor ? "pacientului minor" : "pacientului"} ${signer.patientName}. ` +
    `Declarațiile de mai jos îl privesc pe pacient.`
  );
}
