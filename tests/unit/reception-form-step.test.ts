import { describe, expect, it } from "vitest";

import {
  decideFormReply,
  FORM_ASK_EMAIL_AFTER_NO_RO,
  FORM_ASK_EMAIL_RO,
  FORM_ASK_WHATSAPP_RO,
  formChoiceLine,
  formStepBlock,
  formStepOpening,
} from "@/features/reception/formStep";
import { nodesForTurn } from "@/features/reception/flow/nodesForTurn";
import { FLOW_EDGES, FLOW_NODE_IDS } from "@/features/reception/flow/receptionFlow";

const both = { whatsapp: true, email: true };

describe("formStepOpening", () => {
  it("asks about WhatsApp first when the cabinet sends on it", () => {
    const o = formStepOpening(both);
    expect(o.line).toMatch(/formular de pre-consultație/);
    expect(o.line.endsWith(FORM_ASK_WHATSAPP_RO)).toBe(true);
    expect(o.resolved).toBeUndefined();
  });

  it("an email already given at the booking is used without asking (ticket #76)", () => {
    const o = formStepOpening({ whatsapp: false, email: true }, { emailOnFile: true });
    expect(o.resolved).toBe("email");
    expect(o.line).toMatch(/formular de pre-consultație/);
    expect(o.line).toContain("Vă trimitem linkul către formular pe email.");
    expect(o.line).not.toContain(FORM_ASK_EMAIL_RO);
    // The cabinet does not send forms by email: the address changes nothing.
    expect(formStepOpening({ whatsapp: false, email: false }, { emailOnFile: true }).resolved).toBe("in_office");
  });

  it("asks for an e-mail when the cabinet has no WhatsApp sender", () => {
    expect(formStepOpening({ whatsapp: false, email: true }).line.endsWith(FORM_ASK_EMAIL_RO)).toBe(true);
  });

  it("goes straight to the cabinet, 15 minutes early, when neither channel works", () => {
    const o = formStepOpening({ whatsapp: false, email: false });
    expect(o.resolved).toBe("in_office");
    expect(o.line).toMatch(/la cabinet/);
    expect(o.line).toMatch(/15 minute/);
    expect(o.line).toMatch(/Vă mai pot ajuta cu ceva\?$/);
  });
});

describe("decideFormReply", () => {
  const askWa = `Fiind prima consultație… ${FORM_ASK_WHATSAPP_RO}`;

  it("da to WhatsApp sends the link there", () => {
    expect(decideFormReply(askWa, "confirm", both)).toEqual({ resolve: { channel: "whatsapp" }, detail: "whatsapp" });
  });

  it("nu to WhatsApp asks for the e-mail", () => {
    expect(decideFormReply(askWa, "decline", both)).toEqual({ say: FORM_ASK_EMAIL_AFTER_NO_RO, detail: "ask_email" });
  });

  it("nu to WhatsApp, with no e-mail sending, means the cabinet", () => {
    expect(decideFormReply(askWa, "decline", { whatsapp: true, email: false })).toMatchObject({
      resolve: { channel: "in_office" },
    });
  });

  it("nu to the e-mail question means the cabinet", () => {
    expect(decideFormReply(FORM_ASK_EMAIL_AFTER_NO_RO, "decline", both)).toMatchObject({
      resolve: { channel: "in_office" },
    });
  });

  it("leaves a dictated address, a vague answer or a rephrased question to the model", () => {
    expect(decideFormReply(FORM_ASK_EMAIL_RO, "unclear", both)).toBeNull();
    expect(decideFormReply(askWa, "unclear", both)).toBeNull();
    // "nu" to a read-back of the address means the address is wrong, not "no e-mail".
    expect(decideFormReply("Am notat ion punct pop a rond gmail punct com. Este corect?", "decline", both)).toBeNull();
    // A question cut by barge-in is not the code's question any more.
    expect(decideFormReply(`${askWa} [întrerupt de pacient]`, "confirm", both)).toBeNull();
  });
});

describe("formChoiceLine", () => {
  it("names the channel and ends on the usual question", () => {
    expect(formChoiceLine({ channel: "whatsapp" })).toMatch(/pe WhatsApp.*Vă mai pot ajuta cu ceva\?$/);
    expect(formChoiceLine({ channel: "email", email: "a@b.ro" })).toMatch(/pe email/);
    expect(formChoiceLine({ channel: "in_office" })).toMatch(/15 minute înainte de ora programării/);
  });
});

describe("formStepBlock", () => {
  it("offers e-mail only when the cabinet sends on it", () => {
    expect(formStepBlock(both)).toMatch(/channel "email"/);
    expect(formStepBlock({ whatsapp: true, email: false })).not.toMatch(/channel "email"/);
  });
});

describe("the form step on the conversation map", () => {
  it("has its nodes wired after a booking", () => {
    for (const id of ["form", "form2", "form3"]) expect(FLOW_NODE_IDS.has(id)).toBe(true);
    expect(FLOW_EDGES).toContainEqual({ from: "prog7", to: "form", label: "pacient nou" });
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
