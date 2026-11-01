// Crops of the docs screenshots (public/docs/img) for the home hero flow
// (src/components/features/marketing/illustrations/home-flow.tsx): only the
// part of each screen the hero animates, resized for a ~400 px panel, in both
// themes. The crop rectangles are in the screenshots' own pixels and must
// match CROPS in home-flow.tsx (its overlays are drawn in the same space).
//
//   node scripts/marketing/hero-crops.mjs

import sharp from "sharp";

export const CROPS = {
  programare: { shot: "programari/calendarul", x: 464, y: 345, w: 1095, h: 881 },
  memento: { shot: "primii-pasi/azi-receptie", x: 480, y: 452, w: 1139, h: 916 },
  formulare: { shot: "pacienti/propuneri", x: 480, y: 422, w: 1110, h: 518 },
  consultatia: { shot: "consultatia/inregistrare", x: 480, y: 1115, w: 1258, h: 491 },
  schita: { shot: "consultatia/schita", x: 480, y: 714, w: 1151, h: 833 },
  documente: { shot: "documente/scrisoare-medicala", x: 50, y: 300, w: 1022, h: 760 },
  asistent: { shot: "asistent-ai/card-confirmare", x: 1824, y: 702, w: 1022, h: 690 },
};

const WIDTH = 900;

for (const [id, c] of Object.entries(CROPS)) {
  for (const theme of ["light", "dark"]) {
    const out = `public/assets/hero/${id}.${theme}.webp`;
    await sharp(`public/docs/img/${c.shot}.${theme}.webp`)
      .extract({ left: c.x, top: c.y, width: c.w, height: c.h })
      .resize({ width: Math.min(WIDTH, c.w) })
      .webp({ quality: 82 })
      .toFile(out);
    console.log(out);
  }
}
