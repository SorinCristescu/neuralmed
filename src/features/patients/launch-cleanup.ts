import { duplicateReason, type DuplicateReason } from "@/features/patients/match";
import { isValidCnp } from "@/lib/cnp";
import { toE164 } from "@/lib/phone";

// Curățarea la lansare (#16, spec #1 D17): the one-off pass that brings the
// data written before the new rules up to them. This file is the PLAN, pure:
// from a snapshot of the data it says what would change. The script
// (scripts/launch-cleanup.ts) reads the snapshot, prints the plan as a report
// and, with --apply, writes it. It never joins two patients (Unirea fișelor
// is a person's decision): a possible duplicate is only flagged.

/** Phone columns outside tier2.patients that the cleanup normalises. */
export type PhoneTable = "conversations" | "patient_invitation" | "user_accounts";

export type CleanupSnapshot = {
  patients: {
    id: string;
    /** The cabinet that registered the patient (created_by_practice_id). */
    practiceId: string;
    fullName: string;
    phone: string | null;
    /** legal_guardian.phone of a minor, if any. */
    guardianPhone: string | null;
    dateOfBirth: string | null;
    cnp: string | null;
    cnpValid: boolean | null;
    createdAt: string;
    /** Earliest visit or appointment at that cabinet, if any. */
    firstSeenAt: string | null;
  }[];
  /** Existing Pacient–Cabinet links. */
  links: { patientId: string; practiceId: string }[];
  /** Existing Posibil duplicat pairs, any status (a rejected pair stays rejected). */
  pairs: { practiceId: string; a: string; b: string }[];
  /** Other stored numbers. scope: what must stay unique with the phone (conversations: practice|channel). */
  phones: { table: PhoneTable; id: string; phone: string; scope: string | null }[];
};

export type PhoneFix = { table: PhoneTable | "patients" | "patients.guardian"; id: string; from: string; to: string };

export type CleanupPlan = {
  phoneFixes: PhoneFix[];
  /** Not a phone number by the app's rule: left as is, for a person to fix. */
  unreadablePhones: { table: PhoneFix["table"]; id: string; phone: string }[];
  /** Normalising would clash with a row that already holds the number: left as is. */
  phoneCollisions: PhoneFix[];
  linksToAdd: { patientId: string; practiceId: string; firstSeenAt: string }[];
  cnpToMarkValid: string[];
  cnpInvalid: { id: string; practiceId: string; cnp: string }[];
  /** The same CNP twice in one cabinet: reported, never marked valid. */
  cnpDuplicates: { practiceId: string; cnp: string; ids: string[] }[];
  /** New Posibil duplicat pairs, a < b. */
  pairsToFlag: { practiceId: string; a: string; b: string; reason: DuplicateReason }[];
};

/** A stored number → its fix, unreadable, or nothing to do. */
function normalise(phone: string | null): { to: string } | "unreadable" | null {
  if (phone === null || phone.trim() === "") return null;
  const to = toE164(phone);
  if (to === null) return "unreadable";
  return to === phone ? null : { to };
}

export function planLaunchCleanup(s: CleanupSnapshot): CleanupPlan {
  const plan: CleanupPlan = {
    phoneFixes: [],
    unreadablePhones: [],
    phoneCollisions: [],
    linksToAdd: [],
    cnpToMarkValid: [],
    cnpInvalid: [],
    cnpDuplicates: [],
    pairsToFlag: [],
  };

  // 1. Phones.
  const phoneOf = new Map<string, string | null>();
  const visit = (table: PhoneFix["table"], id: string, phone: string | null) => {
    const n = normalise(phone);
    if (n === "unreadable") plan.unreadablePhones.push({ table, id, phone: phone! });
    else if (n) plan.phoneFixes.push({ table, id, from: phone!, to: n.to });
    return n && n !== "unreadable" ? n.to : phone;
  };
  for (const p of s.patients) {
    phoneOf.set(p.id, visit("patients", p.id, p.phone));
    visit("patients.guardian", p.id, p.guardianPhone);
  }
  // Rows whose number must stay unique within a scope (a conversation thread):
  // a fix onto a number the scope already holds would merge two threads.
  const held = new Set(s.phones.filter((r) => r.scope !== null).map((r) => `${r.scope}|${r.phone}`));
  for (const r of s.phones) {
    const n = normalise(r.phone);
    if (n === "unreadable") {
      plan.unreadablePhones.push({ table: r.table, id: r.id, phone: r.phone });
      continue;
    }
    if (!n) continue;
    const fix = { table: r.table, id: r.id, from: r.phone, to: n.to };
    if (r.scope !== null) {
      const key = `${r.scope}|${n.to}`;
      if (held.has(key)) {
        plan.phoneCollisions.push(fix);
        continue;
      }
      held.add(key);
    }
    plan.phoneFixes.push(fix);
  }

  // 2. Pacient–Cabinet links: every patient, to the cabinet that registered them.
  const linked = new Set(s.links.map((l) => `${l.practiceId}|${l.patientId}`));
  for (const p of s.patients) {
    if (linked.has(`${p.practiceId}|${p.id}`)) continue;
    plan.linksToAdd.push({ patientId: p.id, practiceId: p.practiceId, firstSeenAt: p.firstSeenAt ?? p.createdAt });
  }

  // 3. CNPs: unique within a cabinet (ADR 0001, 0105), checked with the app's rule.
  const byCnp = new Map<string, string[]>();
  for (const p of s.patients) {
    if (!p.cnp) continue;
    const key = `${p.practiceId}|${p.cnp}`;
    byCnp.set(key, [...(byCnp.get(key) ?? []), p.id]);
  }
  for (const [key, ids] of byCnp) {
    if (ids.length > 1) {
      const [practiceId, cnp] = key.split("|");
      plan.cnpDuplicates.push({ practiceId, cnp, ids });
    }
  }
  for (const p of s.patients) {
    if (!p.cnp) continue;
    if (!isValidCnp(p.cnp)) plan.cnpInvalid.push({ id: p.id, practiceId: p.practiceId, cnp: p.cnp });
    else if (p.cnpValid !== true && byCnp.get(`${p.practiceId}|${p.cnp}`)!.length === 1) plan.cnpToMarkValid.push(p.id);
  }

  // 4. Posibil duplicat: the app's rule (duplicateReason) on every pair of
  //    patients a cabinet registered, phones as they will be after step 1. A
  //    patient belongs to the cabinet that registered them (ADR 0001), so
  //    pairs never cross cabinets. Existing pairs, of any status, are never
  //    flagged again (a rejected pair stays rejected).
  const known = new Set(s.pairs.map((x) => `${x.practiceId}|${x.a}|${x.b}`));
  const byPractice = new Map<string, CleanupSnapshot["patients"]>();
  for (const p of s.patients) byPractice.set(p.practiceId, [...(byPractice.get(p.practiceId) ?? []), p]);
  for (const [practiceId, list] of byPractice) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [x, y] = [list[i], list[j]];
        const reason = duplicateReason(
          { fullName: x.fullName, phone: phoneOf.get(x.id) ?? null, dateOfBirth: x.dateOfBirth },
          { fullName: y.fullName, phone: phoneOf.get(y.id) ?? null, dateOfBirth: y.dateOfBirth },
        );
        if (!reason) continue;
        const [a, b] = [x.id, y.id].sort();
        if (known.has(`${practiceId}|${a}|${b}`)) continue;
        plan.pairsToFlag.push({ practiceId, a, b, reason });
      }
    }
  }

  return plan;
}

/** The snapshot as it will be once the plan is written (tests: idempotency). */
export function applyPlanToSnapshot(s: CleanupSnapshot, plan: CleanupPlan): CleanupSnapshot {
  const fixed = new Map(plan.phoneFixes.map((f) => [`${f.table}|${f.id}`, f.to]));
  const valid = new Set(plan.cnpToMarkValid);
  return {
    patients: s.patients.map((p) => ({
      ...p,
      phone: fixed.get(`patients|${p.id}`) ?? p.phone,
      guardianPhone: fixed.get(`patients.guardian|${p.id}`) ?? p.guardianPhone,
      cnpValid: valid.has(p.id) ? true : p.cnpValid,
    })),
    links: [...s.links, ...plan.linksToAdd.map(({ patientId, practiceId }) => ({ patientId, practiceId }))],
    pairs: [...s.pairs, ...plan.pairsToFlag.map(({ practiceId, a, b }) => ({ practiceId, a, b }))],
    phones: s.phones.map((r) => ({ ...r, phone: fixed.get(`${r.table}|${r.id}`) ?? r.phone })),
  };
}
