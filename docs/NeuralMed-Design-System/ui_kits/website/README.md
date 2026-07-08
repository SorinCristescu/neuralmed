# UI Kit — NeuralMed Marketing Website

Single-page marketing site following the **Oberon** source layout (hero on dashed grid, numbered sections, corner-bracket stat rows, dark pricing band, ink footer) with NeuralMed brand colors and product copy from `docs/`.

- `index.html` — entry; loads `WebsiteHome.jsx`
- `WebsiteHome.jsx` — hero, "what it is not", how-it-works, results band, pricing, footer

All primitives come from the compiled design-system bundle (`Button`, `NavBar`, `Footer`, `SectionChip`, `Stat`, `Card`, `Badge`).

The source template's dithered/halftone background imagery is not reproduced (it ships as raster assets we don't own); sections use flat fields and dashed hairlines instead.
