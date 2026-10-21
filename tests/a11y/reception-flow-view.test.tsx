// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// Configurare recepție: the conversation map mounts read-only, marks how many
// lines were said at a node, and reports clicks on nodes.

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Object.defineProperty(window, "DOMMatrixReadOnly", {
    value: class {
      m22 = 1;
      constructor() {}
    },
  });
});

afterEach(cleanup);

const { ReceptionFlowView } = await import("@/components/features/platform/reception/ReceptionFlowView");

describe("ReceptionFlowView", () => {
  it("renders every lane, shows counts and reports node clicks", () => {
    const onNodeClick = vi.fn();
    render(
      <div style={{ width: 1200, height: 800 }}>
        <ReceptionFlowView path={["salut", "router", "prog", "prog3"]} current={["prog3"]} counts={{ prog3: 2 }} onNodeClick={onNodeClick} />
      </div>,
    );
    expect(screen.getByText(/Programare nouă/)).toBeTruthy();
    expect(screen.getByText(/Urgență \(în cod\)/)).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
    fireEvent.click(screen.getByText(/→ cel mult 3 ore/));
    expect(onNodeClick).toHaveBeenCalledWith("prog3");
  });
});
