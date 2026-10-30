// The env that scripts/demo/setup.ts --vercel pushes to the demo Vercel
// project, built from the local demo env. The local env may point at
// services on this machine (a redaction sidecar on :8080, the Inngest dev
// server); the deployed demo cannot reach them.

export const HOSTED_REDACTION_URL = "https://neuralmed-redaction.fly.dev";

const ON_THIS_MACHINE = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|\/|$)/i;

export function deployedEnv(
  local: Record<string, string>,
  opts: { publicUrl: string; inngest?: { eventKey: string; signingKey: string } },
): Record<string, string> {
  const env: Record<string, string> = { ...local, NEXT_PUBLIC_APP_URL: opts.publicUrl };
  delete env.INNGEST_DEV;
  if (env.REDACTION_SERVICE_URL && ON_THIS_MACHINE.test(env.REDACTION_SERVICE_URL)) {
    env.REDACTION_SERVICE_URL = HOSTED_REDACTION_URL;
  }
  if (opts.inngest) {
    env.INNGEST_EVENT_KEY = opts.inngest.eventKey;
    env.INNGEST_SIGNING_KEY = opts.inngest.signingKey;
  }
  for (const [k, v] of Object.entries(env)) {
    if (ON_THIS_MACHINE.test(v)) throw new Error(`${k} points at this machine; the deployed demo cannot reach it.`);
  }
  return env;
}
