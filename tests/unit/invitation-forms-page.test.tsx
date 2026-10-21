// @vitest-environment jsdom

import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/onboarding/server/invitationActions", () => ({ submitInvitationForm: vi.fn() }));

import { InvitationForms } from "@/components/features/onboarding/InvitationForms";

afterEach(cleanup);

const consent = {
  assignmentId: "a1",
  templateName: "Acord de contact",
  isConsent: true,
  required: true,
  schema: { title: "Acord de contact", locale: "ro" as const, fields: [] },
};

describe("InvitationForms", () => {
  it("names the forms signed only at the cabinet, without a button", () => {
    render(
      <InvitationForms
        token="t"
        practiceName="Cabinet Cardio Vita"
        forms={[consent]}
        inOffice={["Consimțământ înregistrare audio"]}
      />,
    );
    expect(screen.getByText(/Consimțământ înregistrare audio se semnează la cabinet/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Completează" })).toHaveLength(1);
  });

  it("ends by saying what is left for the cabinet", () => {
    render(<InvitationForms token="t" practiceName="C" forms={[]} inOffice={["Consimțământ înregistrare audio"]} />);
    expect(screen.getByText("Mulțumim")).toBeTruthy();
    expect(screen.getByText(/Online nu mai aveți nimic de completat/)).toBeTruthy();
    expect(screen.getByText(/se semnează la cabinet/)).toBeTruthy();
  });

  it("ends plainly when nothing is left anywhere", () => {
    render(<InvitationForms token="t" practiceName="C" forms={[]} />);
    expect(screen.getByText(/Nu mai trebuie să faceți nimic/)).toBeTruthy();
  });
});
