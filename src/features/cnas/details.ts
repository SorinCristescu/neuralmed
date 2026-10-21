// tier1.practices.cnas_details (0002). The practice's CNAS contract data.
// Older rows hold only { contractNumber, cui }; every newer key defaults, so
// they still parse.
//
// The CAS activation key (licence series) is deliberately NOT here: it is a
// CNAS login credential and stays in the local agent (signing plan, Q6).

export const CNAS_CONTRACT_TYPES = [
  { value: "medicina_familiei", label: "Medicină de familie" },
  { value: "ambulatoriu_clinic", label: "Ambulatoriu de specialitate clinic" },
  { value: "paraclinic", label: "Paraclinic" },
  { value: "stomatologie", label: "Stomatologie" },
] as const;

// The stored shape. The zod schema that parses it lives in details-schema.ts:
// this module is imported by client components, so it must stay zod-free
// (bundle budget, TASK-080).
export type CnasDetails = {
  cui: string;
  casCode: string;
  contractNumber: string;
  contractType: string;
  environment: "test" | "prod";
};
