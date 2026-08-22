import { z } from "zod";

// Newsletter signup rules — imported by the /contact form (UX validation)
// and by the server action (trust boundary). Pure module.
export const newsletterSchema = z.object({
  email: z.email().max(255),
  lang: z.enum(["ro", "en"]).default("ro"),
  // Honeypot: visually hidden on the form; bots fill it, humans don't.
  website: z.string().max(0).optional(),
});

export type NewsletterInput = z.input<typeof newsletterSchema>;
