// Geometry for annotated screenshots (docs/plans/documentatie.md, "Annotated
// screenshots"). The capture script records each target's box in image
// pixels; the page draws arrows, markers and highlights from those boxes, so
// a recaptured screen moves its annotations with it. Pure: unit-tested.

export type Box = { x: number; y: number; w: number; h: number };

export type Shot = {
  width: number;
  height: number;
  targets: Record<string, Box>;
  // Captured themes; a shot can exist in light only.
  themes: ("light" | "dark")[];
};

export type Side = "sus" | "jos" | "stanga" | "dreapta";

export class UnknownTargetError extends Error {
  constructor(shotId: string, target: string, known: string[]) {
    super(
      `Ecranul „${shotId}” nu are ținta „${target}”. Ținte înregistrate: ${
        known.length ? known.join(", ") : "niciuna"
      }. Adăugați-o în scripts/docs/shots.ts și rulați npm run docs:capture ${shotId}.`,
    );
    this.name = "UnknownTargetError";
  }
}

export function targetBox(shotId: string, shot: Shot, target: string): Box {
  const box = shot.targets[target];
  if (!box) throw new UnknownTargetError(shotId, target, Object.keys(shot.targets));
  return box;
}

const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

// Default side for a label: away from the nearest image edge, so it lands on
// the screenshot rather than off it.
export function autoSide(shot: Shot, box: Box): Side {
  const c = center(box);
  const dx = Math.min(c.x, shot.width - c.x) / shot.width;
  const dy = Math.min(c.y, shot.height - c.y) / shot.height;
  if (dx < dy) return c.x < shot.width / 2 ? "dreapta" : "stanga";
  return c.y < shot.height / 2 ? "jos" : "sus";
}

export type Arrow = {
  // Label anchor and arrow tip, in image pixels.
  from: { x: number; y: number };
  to: { x: number; y: number };
  // SVG path (quadratic curve) from label to target.
  path: string;
  side: Side;
};

// An arrow from a label placed `distance` px off the target's `side` to the
// middle of that side of the target, gently curved.
export function arrowFor(shot: Shot, box: Box, side: Side, distance = 150): Arrow {
  const c = center(box);
  const gap = 6;
  let to: { x: number; y: number };
  let from: { x: number; y: number };
  switch (side) {
    case "sus":
      to = { x: c.x, y: box.y - gap };
      from = { x: c.x - distance * 0.35, y: box.y - distance };
      break;
    case "jos":
      to = { x: c.x, y: box.y + box.h + gap };
      from = { x: c.x - distance * 0.35, y: box.y + box.h + distance };
      break;
    case "stanga":
      to = { x: box.x - gap, y: c.y };
      from = { x: box.x - distance, y: c.y - distance * 0.35 };
      break;
    case "dreapta":
      to = { x: box.x + box.w + gap, y: c.y };
      from = { x: box.x + box.w + distance, y: c.y - distance * 0.35 };
      break;
  }
  from = {
    x: clamp(from.x, 24, shot.width - 24),
    y: clamp(from.y, 24, shot.height - 24),
  };
  // Control point: bend the curve toward the outside of the straight line.
  const ctrl =
    side === "sus" || side === "jos"
      ? { x: to.x, y: from.y }
      : { x: from.x, y: to.y };
  return {
    from,
    to,
    path: `M ${r(from.x)} ${r(from.y)} Q ${r(ctrl.x)} ${r(ctrl.y)} ${r(to.x)} ${r(to.y)}`,
    side,
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const r = (v: number) => Math.round(v * 10) / 10;

export const pct = (v: number, of: number) => `${(v / of) * 100}%`;
