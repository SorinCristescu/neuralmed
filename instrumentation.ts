// Next.js server instrumentation hook — loads the Sentry server/edge
// configs at boot (the client config loads via instrumentation-client.ts).
export async function register() {
  // Demo deployment (docs/plans/cabinet-demo.md): refuse the production
  // database and block messaging hosts before any request is served.
  if (process.env.DEMO_MODE === "1" && process.env.NEXT_RUNTIME === "nodejs") {
    const { assertDemoDatabase, installDemoFetchGuard } = await import("./src/lib/demo/mode");
    assertDemoDatabase();
    installDemoFetchGuard();
  }
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.server.config");
  }
}
