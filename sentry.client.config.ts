import * as Sentry from "@sentry/nextjs";

import { scrubSentryEvent } from "@/lib/observability/scrub";

// Browser-side Sentry (TASK-012). Same PII posture as the server config.
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
    beforeSend(event) {
      return scrubSentryEvent(event);
    },
  });
}
