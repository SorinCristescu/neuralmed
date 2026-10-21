// The whole phone conversation as one map (docs/plans/receptie-ai-v2.md,
// "Toată conversația"). Shared by the Configurare recepție diagram and by
// nodesForTurn, which places each lab turn on it. Ids are stable: lab traces,
// annotations and the docs report refer to them.

export type FlowNodeKind = "step" | "decision" | "tool" | "say" | "end" | "code" | "danger" | "wait";

export type FlowNode = { id: string; label: string; kind: FlowNodeKind; col: number; row: number };
export type FlowEdge = { from: string; to: string; label?: string; back?: boolean };

const n = (id: string, col: number, row: number, label: string, kind: FlowNodeKind = "step"): FlowNode => ({
  id,
  col,
  row,
  label,
  kind,
});

export const FLOW_NODES: FlowNode[] = [
  n("salut", 4, 0, "Salut (fix, din cod)\no singură prezentare + mențiunea AI", "code"),
  n("router", 4, 1.2, "Ce dorește apelantul?\nneclar → „Programare, modificare\nsau informație?”", "decision"),
  n("anytime", 7.5, 0, "La ORICE pas (în cod):\nurgență → 112 · „om” → transfer\ntăcere → reformulează → închide", "code"),

  n("info", 0, 2.6, "Informații\nget_clinic_info", "tool"),
  n("info2", 0, 3.9, "Subiectul e în date?\n(prețuri doar dacă sunt permise)", "decision"),
  n("info3", 0, 5.1, "Răspuns scurt din date\nsau „Nu am informația”", "say"),
  n("info4", 0, 6.3, "„Doriți și o programare?”", "say"),

  n("prog", 1, 2.6, "Programare nouă\nidentificare: nume, telefon, email"),
  n("prog2", 1, 3.9, "Specialitate · tip · medic · zi"),
  n("prog3", 1, 5.0, "check_availability\n→ cel mult 3 ore", "tool"),
  n("prog4", 1, 6.0, "Ora e liberă?\nnu → 2–3 alternative", "decision"),
  n("prog5", 1, 7.3, "stage_booking\n(reverifică slotul)", "tool"),
  n("prog6", 1, 8.3, "O singură citire:\n„… Confirmați?”", "say"),
  n("prog7", 1, 9.6, "commit_action\n„Gata, v-am programat.”", "end"),

  n("form", 0, 9.6, "Pacient nou: formular\n„Folosiți WhatsApp?”", "decision"),
  n("form2", 0, 10.9, "nu → „Adresa de email?”\nset_form_delivery", "tool"),
  n("form3", 0, 12.0, "nici email → la cabinet,\n„veniți cu 15 min mai devreme”", "say"),

  n("anul", 2, 2.6, "Anulare\nidentificare V"),
  n("anul2", 2, 3.9, "list_my_appointments\n(cel mult 3)", "tool"),
  n("anul3", 2, 5.0, "Sub limita de ore?\nda → mesaj", "decision"),
  n("anul4", 2, 6.0, "Ofertă unică:\n„O mutăm în loc?”", "say"),
  n("anul5", 2, 7.3, "stage_cancellation\n(fără motiv)", "tool"),
  n("anul6", 2, 8.3, "„Anulez … Confirmați?”", "say"),
  n("anul7", 2, 9.6, "commit_action\n„Gata, am anulat-o.”", "end"),

  n("mut", 3, 2.6, "Reprogramare\nidentificare V"),
  n("mut2", 3, 3.9, "list_my_appointments\n→ alege programarea", "tool"),
  n("mut3", 3, 5.0, "Sub limita de ore?\nda → mesaj", "decision"),
  n("mut4", 3, 6.0, "Zi și oră nouă\ncheck_availability", "tool"),
  n("mut5", 3, 7.3, "stage_reschedule\n(reverifică slotul)", "tool"),
  n("mut6", 3, 8.3, "„Mut … Confirmați?”", "say"),
  n("mut7", 3, 9.6, "commit_action\n„Gata, am mutat-o.”", "end"),

  n("cand", 4, 2.6, "„Când am programare?”\nidentificare V"),
  n("cand2", 4, 3.9, "list_my_appointments", "tool"),
  n("cand3", 4, 5.0, "Citește cel mult 3", "say"),

  n("msg", 5, 2.6, "Rețetă, rezultate,\nîntârziere, reclamație"),
  n("msg2", 5, 3.9, "take_message", "tool"),
  n("msg3", 5, 5.2, "Fraza pe tip: întârziere\n(peste limită: vă sunăm) ·\nreclamație · mesaj", "say"),

  n("om", 6, 2.6, "„Vreau un om”"),
  n("om2", 6, 3.9, "Transfer posibil?", "decision"),
  n("om3", 6, 5.2, "transfer_to_human\n/ handoff (azi: task)", "tool"),

  n("urg", 7, 2.6, "Urgență (în cod)\nlinia 112 + task urgent", "danger"),
  n("urg2", 7, 3.9, "Apelul se închide", "end"),

  n("off", 8, 2.6, "În afara ariei /\nmanipulare / abuz", "danger"),
  n("off2", 8, 3.9, "„Vă pot ajuta doar cu\nprogramări și informații.”", "say"),

  n("mai", 4, 10.9, "„Vă mai pot ajuta cu ceva?”", "decision"),
  n("end", 4, 12.0, "Rămas-bun · end_call", "end"),
];

const chain = (...ids: string[]): FlowEdge[] => ids.slice(1).map((to, i) => ({ from: ids[i], to }));

export const FLOW_EDGES: FlowEdge[] = [
  { from: "salut", to: "router" },
  ...[
    ["info", "informații"],
    ["prog", "programare"],
    ["anul", "anulare"],
    ["mut", "mutare"],
    ["cand", "„când am?”"],
    ["msg", "cerere"],
    ["om", "om"],
    ["urg", "urgență"],
    ["off", "altceva"],
  ].map(([to, label]) => ({ from: "router", to, label })),
  ...chain("info", "info2", "info3", "info4"),
  ...chain("prog", "prog2", "prog3", "prog4", "prog5", "prog6", "prog7"),
  ...chain("anul", "anul2", "anul3", "anul4", "anul5", "anul6", "anul7"),
  ...chain("mut", "mut2", "mut3", "mut4", "mut5", "mut6", "mut7"),
  ...chain("cand", "cand2", "cand3"),
  ...chain("msg", "msg2", "msg3"),
  ...chain("om", "om2", "om3"),
  ...chain("urg", "urg2"),
  ...chain("off", "off2"),
  { from: "om2", to: "msg2", label: "nu" },
  { from: "prog7", to: "form", label: "pacient nou" },
  { from: "form", to: "form2", label: "nu" },
  { from: "form2", to: "form3", label: "nu" },
  { from: "form", to: "mai", label: "WhatsApp" },
  { from: "form2", to: "mai", label: "email" },
  { from: "form3", to: "mai" },
  ...["info4", "prog7", "anul7", "mut7", "cand3", "msg3"].map((from) => ({ from, to: "mai" })),
  { from: "mai", to: "end", label: "nu" },
  { from: "mai", to: "router", label: "da", back: true },
];

export const FLOW_NODE_IDS = new Set(FLOW_NODES.map((x) => x.id));
