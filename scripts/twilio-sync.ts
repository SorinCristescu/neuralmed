// Point every Twilio number in the account at THIS app's webhooks.
//
//   npm run twilio:sync           # check, then apply
//   npm run twilio:sync -- --dry  # show what would change, write nothing
//
// WHY THIS EXISTS. Twilio validates its webhook signature against the exact
// public URL it called, so the number's VoiceUrl and the running tunnel must
// agree character for character. A cloudflared quick tunnel gets a NEW random
// hostname every restart, so the moment the tunnel is restarted every inbound
// call fails with error 11200 and the caller hears "an application error has
// occurred" — an error about our app being unreachable, phrased as if the app
// itself broke. That misdirection cost three debugging rounds on 2026-08-19.
//
// The preflight is the point as much as the write is: pointing Twilio at a URL
// that does not answer is exactly the state this script exists to prevent, so
// it refuses to write one.

import WebSocket from "ws";

const TWILIO_API = "https://api.twilio.com/2010-04-01";

type TwilioNumber = {
  sid: string;
  phone_number: string;
  friendly_name: string;
  voice_url: string;
  voice_method: string;
  sms_url: string;
  sms_method: string;
};

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`BLOCKED: ${name} is not set in .env.local.`);
    process.exit(1);
  }
  return value;
}

function authHeader(sid: string, token: string): string {
  return `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`;
}

/** The app must ANSWER before Twilio is told to call it. */
async function preflightApp(appUrl: string): Promise<void> {
  const voiceHook = `${appUrl}/api/webhooks/twilio/voice`;
  let res: Response;
  try {
    res = await fetch(voiceHook, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "From=%2B40000000000&To=%2B40000000000",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    console.error(`BLOCKED: ${voiceHook} is unreachable (${(err as Error).message}).`);
    console.error("Start the tunnel and put its hostname in APP_URL first.");
    process.exit(1);
  }
  // 401 is the CORRECT answer: the route rejected an unsigned request. A 200
  // would mean signature validation is not running, and 502/404 means the
  // tunnel resolves but nothing is behind it.
  if (res.status !== 401) {
    console.error(
      `BLOCKED: ${voiceHook} answered HTTP ${res.status}; expected 401 ` +
        "(unsigned request refused). The tunnel is up but the app behind it is not healthy.",
    );
    process.exit(1);
  }
  console.log(`  app        ${appUrl} → 401 on unsigned webhook (healthy)`);
}

/** The relay is the other half of a working call; a warning, not a blocker. */
async function preflightRelay(streamUrl: string | undefined): Promise<void> {
  if (!streamUrl) {
    console.log("  relay      VOICE_STREAM_URL unset — calls will hear the unavailable message");
    return;
  }
  const reachable = await new Promise<boolean>((resolve) => {
    const ws = new WebSocket(streamUrl);
    const done = (ok: boolean) => {
      clearTimeout(timer);
      ws.removeAllListeners();
      ws.close();
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), 15_000);
    ws.on("open", () => done(true));
    ws.on("error", () => done(false));
  });
  console.log(
    reachable
      ? `  relay      ${streamUrl} → WebSocket accepted`
      : `  relay      ${streamUrl} → NOT reachable. Calls will connect and stay silent.\n` +
        "             Run `npm run voice:relay`, tunnel :8081, update VOICE_STREAM_URL.",
  );
}

async function main() {
  const dry = process.argv.includes("--dry");
  const accountSid = required("TWILIO_ACCOUNT_SID");
  const authToken = required("TWILIO_AUTH_TOKEN");
  const appUrl = required("APP_URL").replace(/\/$/, "");
  if (!appUrl.startsWith("https://")) {
    console.error(`BLOCKED: APP_URL must be https (Twilio will not call ${appUrl}).`);
    process.exit(1);
  }

  const voiceUrl = `${appUrl}/api/webhooks/twilio/voice`;
  const smsUrl = `${appUrl}/api/webhooks/twilio/whatsapp`;
  const auth = authHeader(accountSid, authToken);

  console.log(`\nPreflight${dry ? " (dry run)" : ""}:`);
  await preflightApp(appUrl);
  await preflightRelay(process.env.VOICE_STREAM_URL);

  const listed = await fetch(
    `${TWILIO_API}/Accounts/${accountSid}/IncomingPhoneNumbers.json?PageSize=100`,
    { headers: { Authorization: auth } },
  );
  if (!listed.ok) {
    console.error(`BLOCKED: Twilio returned HTTP ${listed.status} listing numbers.`);
    process.exit(1);
  }
  const numbers = ((await listed.json()) as { incoming_phone_numbers: TwilioNumber[] })
    .incoming_phone_numbers;

  console.log(`\n${numbers.length} number(s) in account ${accountSid}:`);
  let changed = 0;
  for (const n of numbers) {
    const needsVoice = n.voice_url !== voiceUrl || n.voice_method !== "POST";
    const needsSms = n.sms_url !== smsUrl || n.sms_method !== "POST";
    console.log(`\n  ${n.phone_number}  ${n.friendly_name}`);
    // The demo deployment's shared reception number points at demo.neuralmed.io
    // (docs/plans/demo-receptie-vocala.md); re-pointing it would send prospects'
    // calls into production.
    if (n.friendly_name.startsWith("NeuralMed demo")) {
      console.log("    demo number — left alone");
      continue;
    }
    if (!needsVoice && !needsSms) {
      console.log("    already current");
      continue;
    }
    if (needsVoice) console.log(`    voice  ${n.voice_url || "(unset)"}\n        →  ${voiceUrl}`);
    if (needsSms) console.log(`    sms    ${n.sms_url || "(unset)"}\n        →  ${smsUrl}`);
    changed++;
    if (dry) continue;

    const body = new URLSearchParams();
    if (needsVoice) {
      body.set("VoiceUrl", voiceUrl);
      body.set("VoiceMethod", "POST");
    }
    if (needsSms) {
      body.set("SmsUrl", smsUrl);
      body.set("SmsMethod", "POST");
    }
    const res = await fetch(
      `${TWILIO_API}/Accounts/${accountSid}/IncomingPhoneNumbers/${n.sid}.json`,
      {
        method: "POST",
        headers: { Authorization: auth, "Content-Type": "application/x-www-form-urlencoded" },
        body,
      },
    );
    console.log(res.ok ? "    updated" : `    FAILED: HTTP ${res.status}`);
    if (!res.ok) process.exitCode = 1;
  }

  console.log(
    changed === 0
      ? "\nNothing to do — every number already points here.\n"
      : dry
        ? `\n${changed} number(s) would change. Re-run without --dry to apply.\n`
        : `\n${changed} number(s) updated.\n`,
  );
  process.exit(process.exitCode ?? 0);
}

main();
