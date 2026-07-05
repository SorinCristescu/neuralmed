# UI Kit — NeuralMed Clinic App

The physician-facing web app (PWA) described in `docs/functional-spec-en.md` / `prd-en.md`. **No visual design source exists for the app** — these screens compose the design-system primitives and the Oberon visual language onto the product's specified flows; they are a faithful application of the system, not a recreation of an existing UI.

- `index.html` — interactive shell; switch screens from the sidebar
- `AppShell.jsx` — top bar + mono sidebar nav
- `ScreenToday.jsx` — today's schedule + reception feed (WhatsApp bookings, AI phone fallback)
- `ScreenScribe.jsx` — scribe draft review: per-field confirm, "Confirm & sign" dialog
- `ScreenRecall.jsx` — chronic-patient recall queue

Screens deliberately not designed (no spec detail worth inventing): Forms builder, Billing/CNAS export — sidebar entries are present but disabled with a note.
