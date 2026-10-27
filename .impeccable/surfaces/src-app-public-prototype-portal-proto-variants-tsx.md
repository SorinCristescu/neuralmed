---
version: 1
slug: "src-app-public-prototype-portal-proto-variants-tsx"
primary_target: "src/app/(public)/prototype/portal/_proto/variants.tsx"
related_targets: ["src/app/(public)/prototype/portal/_proto/ui.tsx","src/app/(public)/prototype/portal/_proto/screens.tsx"]
---

# Patient portal (prototype #81, variant B „Persoana întâi”)

Scope: the patient portal, all screens, on phone, tablet and desktop. Mode: Operate.
Audience: patients and parents, often older (persona „Mihai, 68”), on their own phone, installed as the PWA „NeuralMed”. Jobs: see and act on the family's appointments, fill forms, write to reception, read the record. Constraints: Romanian, formal „dumneavoastră”; desktop keeps the cabinet app's shell (12.5rem sidebar, 56px top bar, square); phone and tablet must feel like a native App Store app (bottom tab bar, large titles, stacked screens with back, bottom sheets, no hamburger).
Captain's answers (2026-10-27): rounded corners on phone and tablet, square on desktop; body text stays Geist Mono; tone warm and family, each person with their own colour.
Structure locked by the captain from the prototype round: variant B (start screen = the family; each person opens Programări / Formulare / Fișa; tabs Acasă, Programări, Mesaje, Profil).

## Direction contract

THESIS: The family is the home screen: each person is a coloured folder that opens into their own app. Refuses the category default of a generic patient dashboard with a greeting, a stats row and same-size tiles.

OWN-WORLD: NeuralMed's ink, warm grays and indigo-for-action, Inter titles and Geist Mono body, carried into a native grammar: warm-gray grouped ground, white rounded cards and inset lists with hairline borders, sheets with a grabber, a translucent tab bar. One colour per person (rose, sky, olive, plum), never a status colour, on the folder tab, the avatar and the person's screen header.

STORY: The patient sees at once who in the family needs something and what, opens that person, acts (confirm, fill, move, read), and is back home in one tap. Nothing clinical is interpreted; reception is one tap away.

FIRST VIEWPORT: Phone: large title „Familia mea” with today's date beneath; the family as stacked folder cards, each a coloured tab with the name, the relation and a count of what is waiting, the waiting items in words and the next appointment inside; the install card only until installed; the tab bar at the bottom. Desktop: the cabinet shell, the same folders as a row of columns.

FORM: Native mobile app inside the NeuralMed world; structure 1 of 1, pinned by the captain, who answered „b” on 2026-10-27 after reviewing the three-variant prototype (A taburi clasice, B persoana întâi, C de făcut). The captain's pin replaces the roll; no concept-seed ran. seed: none (waived by the captain's pin)

Signature interaction: opening a person morphs their folder card into the person screen's coloured header (view transition), and the back gesture returns it. Motion grammar: push from the right, pop to the right, sheets rise with a spring, large title collapses into the nav bar on scroll; exponential ease-out, nothing else moves.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

- A parent sees the child's full Fișa (assumed yes in the prototype).
- Lab history chart (kept), full-record PDF download (kept).
