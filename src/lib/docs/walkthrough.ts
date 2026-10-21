// Guided tours from the docs (docs/plans/asistent-ghid-si-navigare.md, "How
// the docs become tours"). A how-to page's steps already live in MDX; a step
// that names its on-screen target becomes a tour step:
//
//   <Pasi ecran="appointments">
//     <Pas titlu="Deschideți programarea" tinta="programare-neconfirmata">…</Pas>
//     <Pas titlu="Apăsați Confirmă" tinta="buton-confirma">…</Pas>
//   </Pasi>
//
// `ecran` (optional) is a screen-registry id the tour opens first, with an
// optional `tab`; without it the tour runs where the doctor is. `tinta` is a
// data-doc anchor, the same one the screenshots use. Pure text parsing, run
// by scripts/docs/walkthroughs.ts into walkthroughs.generated.ts and checked
// by docs:lint.

export type WalkthroughStep = { title: string; text: string; target?: string };
export type Walkthrough = { screen?: string; tab?: string; steps: WalkthroughStep[] };

const attr = (attrs: string, name: string) => attrs.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];

/** MDX children as one plain sentence: tags dropped (their text kept), no markdown. */
export function plainStepText(mdx: string, max = 280): string {
  const flat = mdx
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** The tours on a page: every <Pasi> block with at least one targeted step. */
export function extractWalkthroughs(src: string): Walkthrough[] {
  const out: Walkthrough[] = [];
  for (const block of src.matchAll(/<Pasi\b([^>]*)>([\s\S]*?)<\/Pasi>/g)) {
    const [, blockAttrs, body] = block;
    const steps: WalkthroughStep[] = [];
    for (const m of body.matchAll(/<Pas\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Pas>)/g)) {
      const [, stepAttrs, children = ""] = m;
      const title = attr(stepAttrs, "titlu") ?? "";
      const target = attr(stepAttrs, "tinta");
      const detail = plainStepText(children);
      steps.push({
        title,
        text: detail ? `${title}. ${detail}` : title,
        ...(target ? { target } : {}),
      });
    }
    if (!steps.some((s) => s.target)) continue;
    const screen = attr(blockAttrs, "ecran");
    const tab = attr(blockAttrs, "tab");
    out.push({ ...(screen ? { screen } : {}), ...(tab ? { tab } : {}), steps });
  }
  return out;
}

/**
 * Whether an app path is the screen a docs `routes:` pattern names:
 * "[id]" stands for one segment, a trailing "/*" for everything below.
 */
export function routeMatches(pattern: string, path: string): boolean {
  const clean = (p: string) => p.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  const want = clean(pattern);
  const have = clean(path);
  if (want.endsWith("/*")) return have === want.slice(0, -2) || have.startsWith(want.slice(0, -1));
  const a = want.split("/");
  const b = have.split("/");
  return a.length === b.length && a.every((seg, i) => (/^\[[^\]]+\]$/.test(seg) ? b[i] !== "" : seg === b[i]));
}
