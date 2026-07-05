import * as Sentry from "@sentry/nextjs";

import { scrubSentryEvent } from "@/lib/observability/scrub";

// Server-side Sentry (TASK-012). No-op without a DSN. PII posture per PRD:
// sendDefaultPii false, beforeSend strips request payloads + scrubs
// CNP/phone patterns, no breadcrumbs from tier2 modules.
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
    beforeSend(event) {
      return scrubSentryEvent(event);
    },
    beforeBreadcrumb(breadcrumb) {
      if (
        breadcrumb.category?.includes("tier2") ||
        breadcrumb.message?.includes("/db/tier2/")
      ) {
        return null;
      }
      return breadcrumb;
    },
  });
}
