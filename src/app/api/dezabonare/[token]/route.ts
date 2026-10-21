import { unsubscribe, unsubscribeSecret } from "@/features/workflows/server/outreach";
import { readUnsubscribeToken } from "@/features/workflows/unsubscribe";

// One-click unsubscribe (RFC 8058), the target of the List-Unsubscribe
// header on Automatizări marketing e-mail: mail clients POST here with
// "List-Unsubscribe=One-Click". People clicking the link in the e-mail land
// on /dezabonare/<token> instead, which asks first.
export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const target = readUnsubscribeToken(token, unsubscribeSecret());
  if (!target) return new Response("Invalid token", { status: 400 });
  await unsubscribe(target.email, target.list);
  return new Response(null, { status: 204 });
}
