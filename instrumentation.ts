// Next.js server instrumentation hook — loads the Sentry server/edge
// configs at boot (the client config loads via instrumentation-client.ts).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.server.config");
  }
}
