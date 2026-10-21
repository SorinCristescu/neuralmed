import { z } from "zod";

import { defineNode, NodeError } from "@/features/workflows/registry";
import { applyWrite } from "@/features/workflows/server/writes";
import {
  describeFields,
  INSERT_TARGETS,
  parseWrite,
  UPDATE_TARGETS,
  WRITE_TARGETS,
  type WriteTarget,
} from "@/features/workflows/writes";

// Database writes (docs/plans/automatizari.md, step 17): change a record or
// add one, among the targets and fields writes.ts allows. No deletes. Test
// runs simulate every write; live writes are audited.

const pairs = z.array(z.object({ name: z.string().trim().min(1).max(80), value: z.unknown() })).min(1).max(10);

const targetOptions = (targets: WriteTarget[]) => targets.map((t) => ({ value: t, label: WRITE_TARGETS[t].label }));

export const dbUpdateNode = defineNode({
  type: "db.update",
  label: "Actualizează în baza de date",
  category: "data",
  description: "Schimbă câmpuri ale unei înregistrări pentru fiecare element (ex. starea unui cabinet din Listă cold).",
  params: z.object({
    target: z.enum(UPDATE_TARGETS as [WriteTarget, ...WriteTarget[]]),
    id: z.string().trim().uuid("Id-ul înregistrării nu este valid."),
    fields: pairs,
  }),
  fields: [
    { key: "target", label: "Ce actualizează", kind: "select", options: targetOptions(UPDATE_TARGETS) },
    { key: "id", label: "Id-ul înregistrării", kind: "text", expression: true, placeholder: "{{ $json.id }}" },
    {
      key: "fields",
      label: "Câmpuri",
      kind: "keyvalue",
      expression: true,
      help: `Permise — Listă cold: ${describeFields("lista_cold")}. Cereri demo: ${describeFields("cereri_demo")}.`,
    },
  ],
  required: ["target", "id", "fields"],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "internal",
  async execute(ctx, items) {
    const out = [];
    for (const it of items) {
      const p = ctx.params(it);
      const write = parseWrite(p.target, p.fields);
      if (!write.ok) throw new NodeError(`„${ctx.node.name}”: ${write.message}`);
      const res = await ctx.write(`${WRITE_TARGETS[p.target].label} ${p.id}`, () =>
        applyWrite({ workflowId: ctx.workflowId, runId: ctx.runId, target: p.target, id: p.id, values: write.values }),
      );
      out.push({ ...it, written: "simulated" in res ? res : { target: p.target, id: p.id, ...write.values } });
    }
    return { main: out };
  },
});

export const dbInsertNode = defineNode({
  type: "db.insert",
  label: "Adaugă în baza de date",
  category: "data",
  description: "Adaugă o înregistrare pentru fiecare element (ex. o activitate în Campanii).",
  params: z.object({
    target: z.enum(INSERT_TARGETS as [WriteTarget, ...WriteTarget[]]),
    fields: pairs,
  }),
  fields: [
    { key: "target", label: "Ce adaugă", kind: "select", options: targetOptions(INSERT_TARGETS) },
    {
      key: "fields",
      label: "Câmpuri",
      kind: "keyvalue",
      expression: true,
      help: `Permise — Activitate campanii: ${describeFields("activitate_campanii")}.`,
    },
  ],
  required: ["target", "fields"],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "internal",
  async execute(ctx, items) {
    const out = [];
    for (const it of items) {
      const p = ctx.params(it);
      const write = parseWrite(p.target, p.fields);
      if (!write.ok) throw new NodeError(`„${ctx.node.name}”: ${write.message}`);
      const res = await ctx.write(`${WRITE_TARGETS[p.target].label}`, () =>
        applyWrite({ workflowId: ctx.workflowId, runId: ctx.runId, target: p.target, id: null, values: write.values }),
      );
      out.push({ ...it, written: "simulated" in res ? res : { target: p.target, ...write.values } });
    }
    return { main: out };
  },
});
