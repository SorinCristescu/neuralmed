import type { NodeShape } from "@/features/workflows/graph";
import { shapeOf, type NodeDef } from "@/features/workflows/registry";
import { emailNode, notifyStaffNode } from "@/features/workflows/nodes/actions";
import { dbSelect } from "@/features/workflows/nodes/db-select";
import {
  dedupeNode,
  filterNode,
  ifNode,
  mergeNode,
  setNode,
  sortLimitNode,
  switchNode,
} from "@/features/workflows/nodes/logic";
import { triggerManual } from "@/features/workflows/nodes/trigger-manual";
import { triggerEvent } from "@/features/workflows/nodes/trigger-event";
import { triggerSchedule } from "@/features/workflows/nodes/trigger-schedule";

// Every node type Automatizări offers. Adding a capability = adding a file
// in this folder and one line here.
export const NODES: NodeDef<unknown>[] = [
  triggerManual,
  triggerSchedule,
  triggerEvent,
  dbSelect,
  filterNode,
  ifNode,
  switchNode,
  setNode,
  mergeNode,
  dedupeNode,
  sortLimitNode,
  notifyStaffNode,
  emailNode,
];

const BY_TYPE = new Map(NODES.map((n) => [n.type, n]));

export function getNode(type: string): NodeDef<unknown> | undefined {
  return BY_TYPE.get(type);
}

export function describeNode(type: string): NodeShape | undefined {
  const def = BY_TYPE.get(type);
  return def ? shapeOf(def) : undefined;
}
