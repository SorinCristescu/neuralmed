import { NextResponse, type NextRequest } from "next/server";

import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { transcribeOnce } from "@/lib/stt/scribe-batch";

// Push-to-talk transcription (TASK-104). The physician's short voice query
// arrives as one audio blob; Deepgram's prerecorded endpoint (ro) returns
// the transcript synchronously — turn-based, no WS. The transcript goes back
// to the client, which sends it through the normal chat action. The audio
// is never stored.

const MAX_BYTES = 5 * 1024 * 1024; // ~5MB ≈ well over a minute of opus

export async function POST(request: NextRequest) {
  const ctx = await getPracticeContext().catch(() => null);
  if (!ctx || !isPhysician(ctx)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("audio");
  if (!(file instanceof Blob) || file.size === 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: "invalid audio" }, { status: 400 });
  }

  try {
    const transcript = await transcribeOnce(
      await file.arrayBuffer(),
      file.type || "audio/webm",
    );
    return NextResponse.json({ transcript: transcript?.trim() || null });
  } catch (err) {
    console.error(
      "[assistant] voice transcription failed:",
      err instanceof Error ? err.message : err,
    );
    return NextResponse.json({ error: "transcription failed" }, { status: 502 });
  }
}
