import "server-only";

// The Whereby REST client (Telemedicina, #253). Reference:
// https://docs.whereby.com/reference/whereby-rest-api-reference
//
// A meeting is a transient room, deleted by Whereby an hour after endDate.
// We ask for a LOCKED room (the patient knocks, the doctor lets them in: the
// waiting room, Q-B6) in «normal» mode (up to 4 participants, direct between
// two of them), with the host URL — the doctor's, carrying the roomKey that
// makes them host. The key never leaves the server and never reaches a log.

const API = "https://api.whereby.dev/v1";

export function wherebyConfigured(): boolean {
  return Boolean(process.env.WHEREBY_API_KEY);
}

function headers(): Record<string, string> {
  return { Authorization: `Bearer ${process.env.WHEREBY_API_KEY ?? ""}`, "Content-Type": "application/json" };
}

export type WherebyMeeting = { meetingId: string; roomUrl: string; hostRoomUrl: string };

export async function createMeeting(input: { endDate: Date; prefix: string }): Promise<WherebyMeeting> {
  const res = await fetch(`${API}/meetings`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      endDate: input.endDate.toISOString(),
      isLocked: true,
      roomMode: "normal",
      roomNamePrefix: input.prefix,
      fields: ["hostRoomUrl"],
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status !== 201) throw new Error(`Whereby ${res.status}: the meeting was not created`);
  const body = (await res.json()) as Partial<WherebyMeeting>;
  if (!body.meetingId || !body.roomUrl || !body.hostRoomUrl) throw new Error("Whereby: incomplete meeting");
  return { meetingId: body.meetingId, roomUrl: body.roomUrl, hostRoomUrl: body.hostRoomUrl };
}

/** Deletes a meeting; one Whereby no longer has is not an error. */
export async function deleteMeeting(meetingId: string): Promise<void> {
  const res = await fetch(`${API}/meetings/${encodeURIComponent(meetingId)}`, {
    method: "DELETE",
    headers: headers(),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status !== 204 && res.status !== 404) throw new Error(`Whereby ${res.status}: the meeting was not deleted`);
}
