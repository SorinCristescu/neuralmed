# NeuralMed

NeuralMed automates the work around the medical act — reception, clinical
documentation, patient follow-up, and CNAS billing — without ever automating
the clinical decision itself. Built for small owner-led medical clinics in
Romania (1–6 physicians).

## Status

Pilot-ready: 115/120 roadmap tasks done; remaining gates and gaps are listed
in [`PRODUCT.md`](PRODUCT.md) § 11. Start with [`PRODUCT.md`](PRODUCT.md)
(what the product is, roles, feature status) and [`DESIGN.md`](DESIGN.md)
(the design system as shipped). Task-level plan:
[`docs/product-roadmap.md`](docs/product-roadmap.md); full requirements:
[`docs/prd.md`](docs/prd.md).

## Getting started

```bash
cp .env.example .env.local   # fill in values as tasks land
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Stack

Next.js (App Router, PWA) · Clerk Organizations · Supabase Postgres
(two-tier PHI isolation: `tier1` / `tier2` / `audit`) · Drizzle · Inngest ·
Claude · Deepgram · ElevenLabs · Twilio · Stripe · Vercel (`fra1`).

## Repository layout

- `src/app/(practice)` — Clerk-org-protected practice app
- `src/app/(patient)` — patient portal (magic link)
- `src/app/(public)` — landing and booking deep links
- `docs/` — PRD, vision, roadmap, feature specs, design references
