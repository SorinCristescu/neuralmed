// PII scrubber for outbound telemetry (TASK-012, PRD § Security
// Considerations): Sentry events must never carry request bodies, query
// strings, or anything matching Romanian CNP / phone patterns. Pure
// functions — unit-tested, no SDK imports.

// CNP: exactly 13 digits, first digit 1-9 (sex/century), not embedded in a
// longer digit run.
const CNP_RE = /(?<!\d)[1-9]\d{12}(?!\d)/g;

// Romanian phones: +40/0040 prefix or national 07xx, allowing spaces, dots,
// or dashes between groups.
const PHONE_RE =
  /(?:\+40|0040)[\s.-]?\d{2,3}(?:[\s.-]?\d{3}){2}|(?<!\d)07\d{2}(?:[\s.-]?\d{3}){2}(?!\d)/g;

export function scrubString(value: string): string {
  return value.replace(CNP_RE, "[cnp]").replace(PHONE_RE, "[phone]");
}

// Deep-scrubs strings inside any JSON-ish structure; leaves other
// primitives untouched. Cycle-safe.
export function scrubValue<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value === "string") {
    return scrubString(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((v) => scrubValue(v, seen)) as T;
  }
  if (value && typeof value === "object") {
    if (seen.has(value)) return value;
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = scrubValue(v, seen);
    }
    return out as T;
  }
  return value;
}

type SentryLikeEvent = {
  request?: {
    data?: unknown;
    query_string?: unknown;
    cookies?: unknown;
    headers?: Record<string, string>;
  };
  breadcrumbs?: { category?: string; message?: string; data?: unknown }[];
};

// beforeSend hook body: drop request payloads wholesale, drop breadcrumbs
// originating in tier2 modules, scrub every remaining string. Generic over
// the concrete SDK event type so Sentry's beforeSend signature is satisfied
// without importing SDK types here.
export function scrubSentryEvent<E extends object>(input: E): E {
  const event = input as SentryLikeEvent;
  if (event.request) {
    delete event.request.data;
    delete event.request.query_string;
    delete event.request.cookies;
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.filter(
      (b) =>
        !(b.category?.includes("tier2") || b.message?.includes("/db/tier2/")),
    );
  }
  return scrubValue(input);
}
