// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/onboarding/server/invitationActions", () => ({
  submitInvitationForm: vi.fn(async () => ({ ok: true, remaining: 0 })),
}));

import { InvitationForms } from "@/components/features/onboarding/InvitationForms";
import { submitInvitationForm } from "@/features/onboarding/server/invitationActions";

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

  it("keeps addressing an adult as the patient", () => {
    render(<InvitationForms token="t" practiceName="C" forms={[consent]} />);
    expect(screen.getByText(/Înainte de consultație, vă rugăm să completați/)).toBeTruthy();
  });
});

// A minor's forms are filled by the Aparținător (#40): the page speaks to
// them and names the child.
describe("InvitationForms for a minor", () => {
  const forChild = "Andrei";

  it("asks the Aparținător to fill the child's forms", () => {
    render(<InvitationForms token="t" practiceName="C" forms={[consent]} forChild={forChild} />);
    expect(screen.getByText("Completați, ca aparținător, formularul pentru Andrei, înainte de consultație.")).toBeTruthy();
    expect(screen.queryByText(/vă rugăm să completați/)).toBeNull();
  });

  it("says on a consent that the Aparținător agrees for the child", () => {
    render(<InvitationForms token="t" practiceName="C" forms={[consent]} forChild={forChild} />);
    fireEvent.click(screen.getByRole("button", { name: "Completează" }));
    expect(screen.getByText(/Vă dați acordul, ca aparținător, pentru Andrei\. Citiți textul înainte de a fi de acord\./)).toBeTruthy();
  });

  it("ends by naming the child", () => {
    render(<InvitationForms token="t" practiceName="C" forms={[]} forChild={forChild} />);
    expect(screen.getByText(/Ați completat tot ce era necesar pentru Andrei înainte de consultație/)).toBeTruthy();
  });
});

// #46: the Aparținător declares they sign in the minor's name before agreeing.
describe("InvitationForms: the Aparținător's declaration", () => {
  const declaration =
    "Ca aparținător (mamă), semnez acest consimțământ în numele pacientului minor Andrei Toma. Declarațiile de mai jos îl privesc pe pacient.";

  it("must be ticked before a minor's consent can be signed, and is sent with it", async () => {
    render(<InvitationForms token="t" practiceName="C" forms={[consent]} forChild="Andrei" guardianDeclaration={declaration} />);
    fireEvent.click(screen.getByRole("button", { name: "Completează" }));
    const agree = screen.getByRole("button", { name: "Sunt de acord" }) as HTMLButtonElement;
    // Let the form's own validation settle: only the declaration holds it back.
    await act(async () => {});
    expect(agree.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: declaration }));
    await waitFor(() => expect(agree.disabled).toBe(false));
    fireEvent.click(agree);
    await vi.waitFor(() =>
      expect(submitInvitationForm).toHaveBeenCalledWith(expect.objectContaining({ assignmentId: "a1", guardianDeclared: true })),
    );
  });

  it("is not shown to an adult", async () => {
    render(<InvitationForms token="t" practiceName="C" forms={[consent]} />);
    fireEvent.click(screen.getByRole("button", { name: "Completează" }));
    expect(screen.queryByText(/semnez acest consimțământ în numele/)).toBeNull();
    await waitFor(() => expect((screen.getByRole("button", { name: "Sunt de acord" }) as HTMLButtonElement).disabled).toBe(false));
  });
});
