import { describe, expect, it } from "vitest";

import { deployedEnv, HOSTED_REDACTION_URL } from "../../scripts/demo/deployed-env";

// What scripts/demo/setup.ts --vercel pushes to the demo Vercel project.
// The local env points at local services; the deployed demo cannot reach them.

const local = {
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  INNGEST_DEV: "1",
  REDACTION_SERVICE_URL: "http://localhost:8080",
  REDACTION_SERVICE_TOKEN: "tok",
  DEMO_MODE: "1",
};

describe("deployedEnv", () => {
  it("points the redaction service at the hosted one when the local env uses a local sidecar", () => {
    const env = deployedEnv(local, { publicUrl: "https://demo.neuralmed.io" });
    expect(env.REDACTION_SERVICE_URL).toBe(HOSTED_REDACTION_URL);
    expect(env.REDACTION_SERVICE_TOKEN).toBe("tok");
  });

  it("keeps a redaction URL that is already hosted", () => {
    const env = deployedEnv({ ...local, REDACTION_SERVICE_URL: "https://redaction.example.com" }, { publicUrl: "https://demo.neuralmed.io" });
    expect(env.REDACTION_SERVICE_URL).toBe("https://redaction.example.com");
  });

  it("uses the public URL, drops INNGEST_DEV and adds the Inngest keys when given", () => {
    const env = deployedEnv(local, { publicUrl: "https://demo.neuralmed.io", inngest: { eventKey: "e", signingKey: "s" } });
    expect(env.NEXT_PUBLIC_APP_URL).toBe("https://demo.neuralmed.io");
    expect(env).not.toHaveProperty("INNGEST_DEV");
    expect(env.INNGEST_EVENT_KEY).toBe("e");
    expect(env.INNGEST_SIGNING_KEY).toBe("s");
  });

  it("refuses any other value that points at this machine", () => {
    expect(() => deployedEnv({ ...local, ELEVENLABS_API_URL: "http://127.0.0.1:9000" }, { publicUrl: "https://demo.neuralmed.io" })).toThrow(
      /ELEVENLABS_API_URL/,
    );
  });
});
