// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Spotlight } from "@/features/assistant/components/Spotlight";
import type { Tour } from "@/features/assistant/navigation/spotlight";

// The Spotlight walks a tour on the live page: each step outlines its
// data-doc target, the steps advance and go back, a missing target falls
// back to text, and Esc closes the tour.

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

Element.prototype.scrollIntoView = vi.fn();

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  push.mockClear();
});

const tour: Tour = {
  title: "Confirmarea unei programări",
  docsHref: "/documentatie/programari/confirmare",
  steps: [
    { target: "buton-confirma", text: "Apăsați Confirmă." },
    { target: "nu-exista", text: "Verificați statusul.", href: "/appointments" },
  ],
};

describe("Spotlight", () => {
  it("outlines the step's target and walks the steps", async () => {
    const target = document.createElement("button");
    target.setAttribute("data-doc", "buton-confirma");
    document.body.appendChild(target);
    const onStep = vi.fn();

    render(<Spotlight tour={tour} onClose={vi.fn()} onStep={onStep} seekTimeoutMs={50} />);
    expect(screen.getByRole("dialog").textContent).toContain("Pasul 1 din 2");
    expect(screen.getByText("Apăsați Confirmă.")).toBeTruthy();
    await waitFor(() => expect(target.scrollIntoView).toHaveBeenCalled());
    expect(onStep).toHaveBeenCalledWith(0, tour.steps[0]);
    expect(screen.queryByText(/Nu găsesc/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Următorul" }));
    expect(push).toHaveBeenCalledWith("/appointments");
    await waitFor(() => expect(screen.getByText(/Nu găsesc acest element/)).toBeTruthy());
    expect(screen.getByRole("button", { name: "Gata" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Înapoi" }));
    expect(screen.getByRole("dialog").textContent).toContain("Pasul 1 din 2");
  });

  it("says a step without a target in words, without searching", () => {
    render(<Spotlight tour={{ title: "T", steps: [{ text: "Completați datele." }] }} onClose={vi.fn()} />);
    expect(screen.getByText("Completați datele.")).toBeTruthy();
    expect(screen.queryByText(/Caut pe ecran|Nu găsesc/)).toBeNull();
  });

  it("closes on Esc and on Gata", async () => {
    const onClose = vi.fn();
    render(<Spotlight tour={{ ...tour, steps: [tour.steps[0]] }} onClose={onClose} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Gata" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
