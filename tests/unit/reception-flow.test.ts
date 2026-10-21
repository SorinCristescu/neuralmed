import { describe, expect, it } from "vitest";

import { nodesForTurn } from "@/features/reception/flow/nodesForTurn";
import { FLOW_EDGES, FLOW_NODE_IDS } from "@/features/reception/flow/receptionFlow";
import type { ReceptionTraceEvent } from "@/features/reception/server/trace";

const tool = (name: string, result: unknown = { ok: true }): ReceptionTraceEvent => ({
  type: "tool",
  name,
  input: {},
  result,
  ms: 10,
});

describe("reception flow map", () => {
  it("every edge joins two existing nodes", () => {
    for (const e of FLOW_EDGES) {
      expect(FLOW_NODE_IDS.has(e.from), e.from).toBe(true);
      expect(FLOW_NODE_IDS.has(e.to), e.to).toBe(true);
    }
  });
});

describe("nodesForTurn", () => {
  it("places an availability lookup on the booking lane", () => {
    expect(nodesForTurn({ events: [tool("check_availability")], reply: "La zece e liber.", urgent: false, previous: "router" })).toEqual(
      ["prog3", "prog4"],
    );
  });

  it("keeps availability on the reschedule lane once the call is rescheduling", () => {
    expect(nodesForTurn({ events: [tool("check_availability")], reply: "Vineri la unsprezece e liber.", urgent: false, previous: "mut2" })).toEqual(
      ["mut4"],
    );
  });

  it("maps staging to the single read-back and a commit to its outcome", () => {
    expect(nodesForTurn({ events: [tool("stage_booking", { stagedId: "s", summary: "Deci… Confirmați?" })], reply: "Deci… Confirmați?", urgent: false, previous: "prog4" })).toEqual(
      ["prog5", "prog6"],
    );
    expect(nodesForTurn({ events: [tool("commit_action", { ok: true, kind: "cancellation" })], reply: "Gata.", urgent: false, previous: "anul6" })).toEqual(
      ["anul7"],
    );
  });

  it("a failed staging stays on the availability decision", () => {
    expect(nodesForTurn({ events: [tool("stage_booking", { ok: false, error: { code: "CONFLICT" } })], reply: "Ora s-a ocupat.", urgent: false, previous: "prog4" })).toEqual(
      ["prog4"],
    );
  });

  it("the deterministic yes commits on the lane of the read-back", () => {
    const events: ReceptionTraceEvent[] = [{ type: "guard", guard: "confirm_deterministic", detail: "confirm" }];
    expect(nodesForTurn({ events, reply: "Confirmat. Mut programarea… Vă mai pot ajuta cu ceva?", urgent: false, previous: "mut6" })).toEqual(
      ["mut7", "mai"],
    );
  });

  it("an emergency goes to the 112 lane whatever came before", () => {
    expect(nodesForTurn({ events: [], reply: "Sunați ACUM la 112", urgent: true, previous: "prog4" })).toEqual(["urg", "urg2"]);
  });

  it("a handoff goes to the human lane", () => {
    const events: ReceptionTraceEvent[] = [{ type: "guard", guard: "handoff", detail: "cere un om" }];
    expect(nodesForTurn({ events, reply: "Am transmis conversația…", urgent: false, previous: "router" })).toEqual(["om", "om2", "om3"]);
  });

  it("a plain question stays where the call is, and the closing question lands on «mai»", () => {
    expect(nodesForTurn({ events: [], reply: "Ce zi v-ar conveni?", urgent: false, previous: "prog2" })).toEqual(["prog2"]);
    expect(nodesForTurn({ events: [], reply: "Cu ce vă pot ajuta?", urgent: false, previous: null })).toEqual(["router"]);
    expect(nodesForTurn({ events: [], reply: "Nu am făcut nicio modificare. Vă mai pot ajuta cu ceva?", urgent: false, previous: "prog6" })).toEqual(["mai"]);
  });

  it("clinic information uses the info lane", () => {
    expect(nodesForTurn({ events: [tool("get_clinic_info")], reply: "Suntem pe Str. Testului 1.", urgent: false, previous: "router" })).toEqual(
      ["info", "info2", "info3"],
    );
  });
});
