import { canManage, isPhysician, type MemberCaps } from "@/lib/auth/capabilities";

// Rapoarte (7.11): who opens them and what each one sees — the same rule as
// canOpen("reports"), plus the scope of every series.
//
//   administrator (the titular included) → the whole cabinet, any physician
//                                          or specialty filter, the Recepția
//                                          AI and the cabinet's AI usage;
//   physician                            → their own activity only: the
//                                          filter is forced to them, no
//                                          Recepția AI, and of the AI only
//                                          their own scribe drafts (AI usage
//                                          is logged per cabinet, not per
//                                          member);
//   anyone else                          → null: no page, no data.

export type ReportsScope = {
  physicianId: string | null;
  specialty: string | null;
  reception: boolean;
  aiUsage: "cabinet" | "own";
};

export function reportsScope(
  member: MemberCaps & { memberId: string },
  request: { physicianId?: string | null; specialty?: string | null },
): ReportsScope | null {
  if (canManage(member)) {
    return {
      physicianId: request.physicianId || null,
      specialty: request.specialty || null,
      reception: true,
      aiUsage: "cabinet",
    };
  }
  if (isPhysician(member)) {
    return { physicianId: member.memberId, specialty: null, reception: false, aiUsage: "own" };
  }
  return null;
}
