import { isDemo } from "@/lib/demo/mode";

// Telemedicina (docs/plans/telemedicina.md, #250): who may offer
// Teleconsultații. Pure and client-safe.
//
// A doctor qualifies by a specialty from HG 1133/2022 (Anexa 1, art. 2) that
// the Platform keeps allowed (tier1.teleconsult_specialties). They offer
// Teleconsultații once the cabinet's admin has turned telemedicine on, has
// picked them, and they passed the test call (Q-A7).

/** The whole feature: always on in the demo, in production only with TELEMEDICINE_ENABLED=1 (Q-F2). */
export function telemedicineEnabled(): boolean {
  return isDemo() || process.env.TELEMEDICINE_ENABLED === "1";
}

/** One row of tier1.teleconsult_specialties. */
export type TeleconsultRule = {
  specialtyCode: string;
  /** The Platform's switch: off pauses the specialty for every cabinet. */
  enabled: boolean;
  /** Future art. 30¹² rule: a new patient sees the doctor in the cabinet first. */
  inPersonFirst: boolean;
};

export type TeleconsultMember = {
  role: string;
  status: string;
  specialty: string | null;
  /** The admin picked this doctor for Teleconsultații. */
  teleconsultEnabled: boolean;
  teleconsultTestPassedAt: Date | null;
};

export type IneligibleReason =
  | "not_physician"
  | "suspended"
  | "no_specialty"
  | "specialty_not_listed"
  | "specialty_disabled";

export type Eligibility = { ok: true } | { ok: false; reason: IneligibleReason };

function ruleFor(specialty: string | null, rules: readonly TeleconsultRule[]): TeleconsultRule | undefined {
  return specialty ? rules.find((r) => r.specialtyCode === specialty) : undefined;
}

/** Whether the admin may pick this member for Teleconsultații, and why not. */
export function physicianEligibility(member: Omit<TeleconsultMember, "teleconsultEnabled" | "teleconsultTestPassedAt">, rules: readonly TeleconsultRule[]): Eligibility {
  if (member.role !== "physician") return { ok: false, reason: "not_physician" };
  if (member.status !== "active") return { ok: false, reason: "suspended" };
  if (!member.specialty) return { ok: false, reason: "no_specialty" };
  const rule = ruleFor(member.specialty, rules);
  if (!rule) return { ok: false, reason: "specialty_not_listed" };
  if (!rule.enabled) return { ok: false, reason: "specialty_disabled" };
  return { ok: true };
}

/** Patients may book this doctor for a Teleconsultație. */
export function canOfferTeleconsults(
  practice: { telemedicineEnabled: boolean },
  member: TeleconsultMember,
  rules: readonly TeleconsultRule[],
): boolean {
  return (
    practice.telemedicineEnabled &&
    member.teleconsultEnabled &&
    member.teleconsultTestPassedAt !== null &&
    physicianEligibility(member, rules).ok
  );
}

/** A new patient must first see a doctor of this specialty in the cabinet. */
export function requiresPriorVisit(specialty: string | null, rules: readonly TeleconsultRule[]): boolean {
  return ruleFor(specialty, rules)?.inPersonFirst ?? false;
}

/** Why a doctor shows greyed out in Organizație › Teleconsultații (Q-A6). */
export function eligibilityLabel(reason: IneligibleReason, specialtyName?: string): string {
  switch (reason) {
    case "not_physician":
      return "Doar medicii pot oferi Teleconsultații.";
    case "suspended":
      return "Contul medicului este suspendat.";
    case "no_specialty":
      return "Medicul nu are o specialitate setată.";
    case "specialty_not_listed":
      return `${specialtyName ?? "Specialitatea"} nu este în lista HG 1133/2022.`;
    case "specialty_disabled":
      return `${specialtyName ?? "Specialitatea"} este oprită temporar pentru Teleconsultații.`;
  }
}
