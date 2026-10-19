import { createHub } from "./hub";

// NeuralMed agent hub — entrypoint (docs/cnas-agent-protocol.md).
// Run: `npm run agent:hub` (env: PORT default 8082, AGENT_JWT_SECRET,
// AGENT_HUB_SECRET, APP_URL). Fails closed: without both secrets it refuses
// to start, because a hub that accepts any agent or any dispatcher is worse
// than no hub.

const port = Number(process.env.PORT ?? 8082);
const jwtSecret = process.env.AGENT_JWT_SECRET ?? "";
const hubSecret = process.env.AGENT_HUB_SECRET ?? "";
const appUrl = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "";

if (jwtSecret.length < 32 || hubSecret.length < 32 || !appUrl) {
  console.error(
    "[agent-hub] AGENT_JWT_SECRET and AGENT_HUB_SECRET (≥ 32 chars each) and APP_URL are required.",
  );
  process.exit(1);
}

const hub = createHub({ jwtSecret, hubSecret, appUrl });
hub.server.listen(port, () => console.log(`[agent-hub] listening on :${port}/agent`));

// Agents reconnect on their own; a deploy just drops them for a few seconds.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    console.log(`[agent-hub] ${signal}: closing`);
    void hub.close().then(() => process.exit(0));
  });
}
