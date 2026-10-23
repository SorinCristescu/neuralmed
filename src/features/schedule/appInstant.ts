import { z } from "zod";

import { parseAppInstant } from "@/lib/datetime";

// A timestamp field the staff calendar sends (ticket #3): Romania wall time
// without an offset ("2026-10-23T10:00:00"), or an instant with one. Either
// leaves as a UTC ISO instant. Its own module because a "use server" file may
// export only async functions, and this is tested on its own.
export const appInstant = z.string().transform((value, ctx) => {
  const instant = parseAppInstant(value);
  if (Number.isNaN(instant.getTime())) {
    ctx.addIssue({ code: "custom", message: "Dată invalidă." });
    return z.NEVER;
  }
  return instant.toISOString();
});
