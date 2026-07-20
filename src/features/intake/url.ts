// Patient-facing pre-visit intake URL. Pure (not "use server") so it can be
// imported by the booking confirmation and the reminder nudge. APP_URL is the
// app's public URL (also used for webhook callbacks); NEXT_PUBLIC_APP_URL is
// the dev fallback.
export function intakeUrl(token: string): string {
  const base = (
    process.env.APP_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3000"
  ).replace(/\/$/, "");
  return `${base}/intake/${token}`;
}
