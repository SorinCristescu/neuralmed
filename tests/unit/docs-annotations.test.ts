import { describe, expect, it } from "vitest";

import { arrowFor, autoSide, targetBox, UnknownTargetError, type Shot } from "@/lib/docs/annotations";

// Annotated screenshots: arrows come from the captured target boxes, so a
// recapture moves them; an unknown target is a loud error, never a stray
// arrow pointing at nothing.

const shot: Shot = {
  width: 1440,
  height: 900,
  themes: ["light", "dark"],
  targets: {
    "buton-confirma": { x: 400, y: 700, w: 120, h: 36 },
    "colt-dreapta": { x: 1300, y: 420, w: 100, h: 40 },
  },
};

describe("targetBox", () => {
  it("returns the recorded box", () => {
    expect(targetBox("programari/confirmare", shot, "buton-confirma")).toEqual(shot.targets["buton-confirma"]);
  });

  it("fails with a message naming the shot, the target and the fix", () => {
    expect(() => targetBox("programari/confirmare", shot, "buton-muta")).toThrow(UnknownTargetError);
    expect(() => targetBox("programari/confirmare", shot, "buton-muta")).toThrow(
      /programari\/confirmare.*buton-muta.*buton-confirma, colt-dreapta.*docs:capture/,
    );
  });
});

describe("arrows", () => {
  it("points at the middle of the chosen side of the target", () => {
    const box = shot.targets["buton-confirma"];
    const up = arrowFor(shot, box, "sus");
    expect(up.to).toEqual({ x: 460, y: 694 });
    expect(up.from.y).toBeLessThan(box.y);
    const left = arrowFor(shot, box, "stanga");
    expect(left.to).toEqual({ x: 394, y: 718 });
    expect(left.path.startsWith("M ")).toBe(true);
  });

  it("keeps the label on the image", () => {
    const right = arrowFor(shot, shot.targets["colt-dreapta"], "dreapta");
    expect(right.from.x).toBeLessThanOrEqual(shot.width - 24);
  });

  it("places labels away from the nearest edge by default", () => {
    expect(autoSide(shot, shot.targets["colt-dreapta"])).toBe("stanga");
    expect(autoSide(shot, shot.targets["buton-confirma"])).toBe("sus");
  });
});
