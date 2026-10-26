import { describe, expect, it } from "vitest";

import {
  decideFormReply,
  FORM_ASK_EMAIL_RO,
  formChoiceLine,
  formStepBlock,
  formStepOpening,
} from "@/features/reception/formStep";
import { nodesForTurn } from "@/features/reception/flow/nodesForTurn";
import { FLOW_EDGES, FLOW_NODES, FLOW_NODE_IDS } from "@/features/reception/flow/receptionFlow";

const email = { email: true };

// No WhatsApp (ADR-0002): the link goes by e-mail, or the form is filled in
// at the cabinet.
describe("formStepOpening", () => {
  it("asks for an e-mail address when the cabinet sends forms by e-mail", () => {
    const o = formStepOpening(email);
    expect(o.line).toMatch(/formular de pre-consultație/);
    expect(o.line.endsWith(FORM_ASK_EMAIL_RO)).toBe(true);
    expect(o.line).not.toMatch(/whatsapp/i);
    expect(o.resolved).toBeUndefined();
  });

  it("an email already given at the booking is used without asking (ticket #76)", () => {
    const o = formStepOpening({ email: true }, { emailOnFile: true });
    expect(o.resolved).toBe("email");
    expect(o.line).toMatch(/formular de pre-consultație/);
    expect(o.line).toContain("Vă trimitem linkul către formular pe email.");
    expect(o.line).not.toContain(FORM_ASK_EMAIL_RO);
    // The cabinet does not send forms by email: the address changes nothing.
    expect(formStepOpening({ email: false }, { emailOnFile: true }).resolved).toBe("in_office");
  });

  it("asks for an e-mail when none was given at the booking", () => {
    expect(formStepOpening({ email: true }).line.endsWith(FORM_ASK_EMAIL_RO)).toBe(true);
  });

  it("goes straight to the cabinet, 15 minutes early, when the cabinet does not send by e-mail", () => {
    const o = formStepOpening({ email: false });
    expect(o.resolved).toBe("in_office");
    expect(o.line).toMatch(/la cabinet/);
    expect(o.line).toMatch(/15 minute/);
    expect(o.line).toMatch(/Vă mai pot ajuta cu ceva\?$/);
  });
});

describe("decideFormReply", () => {
  const askEmail = `Fiind prima consultație… ${FORM_ASK_EMAIL_RO}`;

  it("nu to the e-mail question means the cabinet", () => {
    expect(decideFormReply(askEmail, "decline", email)).toMatchObject({
      resolve: { channel: "in_office" },
    });
  });

  it("leaves a dictated address, a vague answer or a rephrased question to the model", () => {
    expect(decideFormReply(askEmail, "unclear", email)).toBeNull();
    // A bare "da" carries no address: the model asks for it.
    expect(decideFormReply(askEmail, "confirm", email)).toBeNull();
    // "nu" to a read-back of the address means the address is wrong, not "no e-mail".
    expect(decideFormReply("Am notat ion punct pop a rond gmail punct com. Este corect?", "decline", email)).toBeNull();
    // A question cut by barge-in is not the code's question any more.
    expect(decideFormReply(`${askEmail} [întrerupt de pacient]`, "decline", email)).toBeNull();
  });
});

describe("formChoiceLine", () => {
  it("names the channel and ends on the usual question", () => {
    expect(formChoiceLine({ channel: "email", email: "a@b.ro" })).toMatch(/pe email.*Vă mai pot ajuta cu ceva\?$/);
    expect(formChoiceLine({ channel: "in_office" })).toMatch(/15 minute înainte de ora programării/);
  });
});

describe("formStepBlock", () => {
  it("offers e-mail only when the cabinet sends on it, and never WhatsApp", () => {
    expect(formStepBlock(email)).toMatch(/channel "email"/);
    expect(formStepBlock({ email: false })).not.toMatch(/channel "email"/);
    for (const ch of [email, { email: false }]) expect(formStepBlock(ch)).not.toMatch(/whatsapp/i);
  });
});

describe("the form step on the conversation map", () => {
  it("has its nodes wired after a booking", () => {
    for (const id of ["form", "form2", "form3"]) expect(FLOW_NODE_IDS.has(id)).toBe(true);
    expect(FLOW_EDGES).toContainEqual({ from: "prog7", to: "form", label: "pacient nou" });
  });

  it("no longer offers WhatsApp", () => {
    const text = [...FLOW_NODES.map((x) => x.label), ...FLOW_EDGES.map((e) => e.label ?? "")].join("\n");
    expect(text).not.toMatch(/whatsapp/i);
  });

  it("places code and tool outcomes of the step", () => {
    const guard = (detail: string) => [{ type: "guard" as const, guard: "form_step" as const, detail }];
    expect(nodesForTurn({ events: guard("in_office"), reply: "…", urgent: false, previous: "form" })).toContain("form3");
    expect(
      nodesForTurn({
        events: [{ type: "tool", name: "set_form_delivery", input: {}, result: { ok: true, channel: "email" }, ms: 5 }],
        reply: "Vă trimitem linkul către formular pe email. Vă mai pot ajuta cu ceva?",
        urgent: false,
        previous: "form",
      }),
    ).toEqual(["form", "form2", "mai"]);
  });

  it("still tells a code-committed reschedule from a booking", () => {
    const events = [{ type: "guard" as const, guard: "confirm_deterministic" as const, detail: "confirm" }];
    expect(nodesForTurn({ events, reply: "Gata, am mutat programarea de la luni la marți. Vă mai pot ajuta cu ceva?", urgent: false, previous: "mut6" })).toContain("mut7");
    expect(nodesForTurn({ events, reply: "Gata, am anulat programarea. Vă mai pot ajuta cu ceva?", urgent: false, previous: "anul6" })).toContain("anul7");
  });
});
