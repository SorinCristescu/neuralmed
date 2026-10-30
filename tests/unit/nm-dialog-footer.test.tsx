// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";

afterEach(cleanup);

function Harness(props: { onOpenChange: (open: boolean) => void; footer?: React.ComponentProps<typeof NMDialogFooter> }) {
  return (
    <NMDialog open onOpenChange={props.onOpenChange}>
      <NMDialogContent aria-describedby={undefined}>
        <NMDialogHeader>
          <NMDialogTitle>Titlu</NMDialogTitle>
        </NMDialogHeader>
        <NMDialogFooter {...props.footer}>
          <NMButton>Salvează</NMButton>
        </NMDialogFooter>
      </NMDialogContent>
    </NMDialog>
  );
}

const footer = () => document.querySelector('[data-slot="nm-dialog-footer"]') as HTMLElement;

// #169: every dialog's action row has „Închide” on the left, unless the
// dialog turns it off; it closes like the X.
describe("NMDialogFooter", () => {
  it("puts „Închide” first and it closes the dialog", () => {
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    const buttons = within(footer()).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Închide", "Salvează"]);
    fireEvent.click(buttons[0]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("leaves it out with close={false}", () => {
    render(<Harness onOpenChange={() => undefined} footer={{ close: false }} />);
    expect(within(footer()).queryByRole("button", { name: "Închide" })).toBeNull();
  });

  it("can be disabled while the dialog works", () => {
    render(<Harness onOpenChange={() => undefined} footer={{ closeDisabled: true }} />);
    expect((within(footer()).getByRole("button", { name: "Închide" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps the header clear of the X", () => {
    render(<Harness onOpenChange={() => undefined} />);
    const header = document.querySelector('[data-slot="nm-dialog-header"]') as HTMLElement;
    expect(header.className).toMatch(/\bpr-\d/);
    expect(screen.getAllByRole("button", { name: "Închide" })).toHaveLength(2); // X + footer
  });
});
