import type { NodeShape } from "@/features/workflows/graph";
import { shapeOf, type NodeDef } from "@/features/workflows/registry";
import { emailNode, notifyStaffNode } from "@/features/workflows/nodes/actions";
import { httpRequestNode, slackMessageNode } from "@/features/workflows/nodes/connect";
import { dbSelect } from "@/features/workflows/nodes/db-select";
import { dbInsertNode, dbUpdateNode } from "@/features/workflows/nodes/db-write";
import { demoAccessNode } from "@/features/workflows/nodes/demo-access";
import { approvalNode, batchNode, subWorkflowNode, waitNode } from "@/features/workflows/nodes/flow";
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
import { triggerWebhook } from "@/features/workflows/nodes/trigger-webhook";

// Every node type Automatizări offers. Adding a capability = adding a file
// in this folder and one line here.
export const NODES: NodeDef<unknown>[] = [
  triggerManual,
  triggerSchedule,
  triggerEvent,
  triggerWebhook,
  dbSelect,
  dbUpdateNode,
  dbInsertNode,
  filterNode,
  ifNode,
  switchNode,
  setNode,
  mergeNode,
  dedupeNode,
  sortLimitNode,
  waitNode,
  approvalNode,
  subWorkflowNode,
  batchNode,
  notifyStaffNode,
  emailNode,
  demoAccessNode,
  slackMessageNode,
  httpRequestNode,
];

const BY_TYPE = new Map(NODES.map((n) => [n.type, n]));

export function getNode(type: string): NodeDef<unknown> | undefined {
  return BY_TYPE.get(type);
}

export function describeNode(type: string): NodeShape | undefined {
  const def = BY_TYPE.get(type);
  return def ? shapeOf(def) : undefined;
}
