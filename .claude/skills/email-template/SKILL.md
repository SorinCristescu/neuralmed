---
name: email-template
description: "NeuralMed's e-mail design pattern. Use when writing, changing or sending any e-mail the product sends: a new template (transactional, notification, outreach, auth code), a change to an existing one, a Resend send, or an e-mail step in Automatizări."
---

# E-mail templates

Every e-mail NeuralMed sends wears one frame and speaks Romanian. The frame is code: `src/lib/email/branded.ts`. Read it first; it is the single source of truth for the tokens (colours, fonts, label styles), the BrandLock header and the footer. Model each new template on the two approved ones:

- `src/lib/email/verification-code.ts`: a short message built around one value (the sign-in code).
- `src/features/demo/email.ts`: a long message with a button, a quoted reason, a details table, a numbered list and a meeting note.

## Steps

1. **Content first.** Write the Romanian copy with the user before any markup:
   - the formal "dumneavoastră" register;
   - the subject: the key value or the person's name first;
   - a one-line preheader;
   - the header tag;
   - the eyebrow, the title and the intro;
   - the single action;
   - the footer's "why you receive this" line.
2. **Build on the frame.**
   - Call `brandedEmail({ title, preheader, tag, rows, footer, assetBase })`.
   - Open with `introRow`. Close with `signatureRow()` when replies are welcome.
   - The blocks in between come from the frame's helpers:
     - **Action** (`actionRow`): a full-width indigo bar button, mono uppercase.
     - **Callout** (`calloutRow`): a soft block with a 2px left rule; `tone: "warning"` (amber) for "was this you?".
     - **Details** (`detailsRow`): a table with a `surface` header row and `LABEL` / `BODY` cells.
     - **Note** (`noteRow`): a quiet `surface` block.
     - **List:** numbered `01`, `02`, `03` in `primary`, copied from `src/features/demo/email.ts`.
     - **Value block:** a large mono value in a 1px ink frame, copied from `verification-code.ts`.
   - Automatic notices close with `teamSignOffRow()` instead of the reply line.
3. **Write the plain-text twin.** It carries the same content and the raw link. The mailto fallback reuses it, and so do clients without HTML.
4. **Send through `sendViaResend({ to, subject, text, html })`.**
   - The sender (`RESEND_FROM`, office@neuralmed.io) and the reply-to come from the environment.
   - E-mail to a Pacient goes through `sendPatientEmail` (`src/features/notifications/server/patient-email.ts`) instead, never `sendViaResend`. It sets the sender to „Cabinet X (prin NeuralMed)” <programari@neuralmed.io> and writes the row in the jurnalul emailurilor. A new patient e-mail adds its kind and label in `src/features/notifications/patient-email-kinds.ts`.
   - Pass `assetBase` from `APP_URL`, so the brand images resolve.
5. **Test.** Add a unit test next to `tests/unit/demo-email.test.ts`. It must check:
   - the subject;
   - the key copy;
   - the action's href;
   - the absolute brand image URLs;
   - that every value a person typed comes out escaped.
6. **Show it before it goes live.**
   - Render the HTML to the scratchpad, open it in the browser and screenshot it.
   - Send it to the user's own inbox when they ask.
   - Wire it into a live flow only after the user approves the look. That is the user's standing rule.

Done when the tests are green, the user has approved the preview, and the plain-text twin matches the HTML.

## Rules

- **Inline-styled tables only.** Outlook ignores the rest.
- **The BrandLock comes from the frame.** It uses the PNGs in `public/assets/email/`. A new image is a PNG in that folder at 2x, published before the template ships, because Gmail drops SVG.
- **`escapeHtml` every value a person typed:** names, practice names, messages.
- **Square, flat, ink-bordered, like the app** (DESIGN.md).
  - Indigo appears only on the action and on links.
  - Status colours keep their app meaning (success, warning).
- **Romanian diacritics everywhere** (ș ț ă î â), subject included.
- **Clerk e-mails** live in `src/lib/email/clerk.ts`, one renderer per slug (`CLERK_SLUGS`). They reach us through the `email.created` webhook in `src/app/api/webhooks/clerk/route.ts` once a template's "Delivered by Clerk" is off. Turn that off only for a slug `clerkEmail` renders: Clerk sends nothing for it after that. The template variables arrive nested in `data.data` (`org.name` as `{ org: { name } }`), with dates and durations in English; `ro()` translates them.
