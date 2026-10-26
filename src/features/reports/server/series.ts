import "server-only";

import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";

// Time series for the reports dashboard — tier1 aggregates only (counts,
// cents, seconds, tokens), plus one content-free count over tier2 (scribe
// drafts). Every query takes the same filter: period, optional physician,
// optional specialty; all bucket on the same grain so the charts line up.

export type SeriesFilter = {
  fromIso: string;
  toIso: string;
  bucket: "day" | "week" | "month";
  physicianId?: string | null;
  specialty?: string | null;
};

export type Point = { date: string } & Record<string, number | string>;

export type SchedulingPoint = {
  date: string;
  booked: number;
  completed: number;
  cancelled: number;
  noShow: number;
  /** Recepția AI: the phone, plus the old WhatsApp bookings (ADR-0002). */
  phone: number;
  portal: number;
  /** Venit direct (ticket #10): patients who came without an appointment. */
  direct: number;
  manual: number;
};

export type AiPoint = {
  date: string;
  chat: number; // assistant turns
  extract: number; // document extractions
  formDraft: number;
  classify: number;
  scribeDrafts: number;
  sttMinutes: number;
  ttsChars: number;
  tokens: number;
};

export type ReceptionPoint = {
  date: string;
  /** Every session, including the old WhatsApp ones (ADR-0002). */
  sessions: number;
  booked: number;
  rescheduled: number;
  cancelled: number;
  escalated: number;
  abandoned: number;
};

export type RevenuePoint = {
  date: string;
  issuedCents: number;
  paidCents: number;
  invoices: number;
};

export type Breakdown = { key: string; label: string; value: number; secondary?: number }[];

const grain = (f: SeriesFilter) =>
  f.bucket === "month" ? sql`'YYYY-MM-01'` : sql`'YYYY-MM-DD'`;
const trunc = (f: SeriesFilter, col: ReturnType<typeof sql>) =>
  sql`to_char(date_trunc(${sql.raw(`'${f.bucket}'`)}, ${col}), ${grain(f)})`;

// Physician/specialty scope, resolved to a member-id set (specialty lives on
// members, not appointments).
function physicianScope(ctx: PracticeContext, f: SeriesFilter) {
  if (f.physicianId) return sql`and a.physician_id = ${f.physicianId}`;
  if (f.specialty) {
    return sql`and a.physician_id in (
      select id from tier1.members
      where practice_id = ${ctx.practiceId} and specialty = ${f.specialty})`;
  }
  return sql``;
}

export async function schedulingSeries(
  ctx: PracticeContext,
  f: SeriesFilter,
): Promise<SchedulingPoint[]> {
  const rows = (await db1.execute(sql`
    select ${trunc(f, sql`a.starts_at`)} as date,
      count(*) filter (where a.status in ('booked','confirmed'))::int as booked,
      count(*) filter (where a.status = 'completed')::int as completed,
      count(*) filter (where a.status = 'cancelled')::int as cancelled,
      count(*) filter (where a.status = 'no_show')::int as no_show,
      -- The appointment Canal values (0015, 0110). 'phone_ai' is the Recepția
      -- AI on the phone, counted with the old 'whatsapp' rows (ADR-0002);
      -- «Manual» is a booking a member made in the calendar.
      count(*) filter (where a.channel in ('phone_ai','whatsapp'))::int as phone,
      count(*) filter (where a.channel = 'portal')::int as portal,
      count(*) filter (where a.channel = 'direct')::int as direct,
      count(*) filter (where a.channel not in ('whatsapp','phone_ai','portal','direct'))::int as manual
    from tier1.appointments a
    where a.practice_id = ${ctx.practiceId}
      and a.starts_at between ${f.fromIso}::timestamptz and ${f.toIso}::timestamptz
      ${physicianScope(ctx, f)}
    group by 1 order by 1
  `)) as unknown as Record<string, number | string>[];
  return rows.map((r) => ({
    date: String(r.date),
    booked: Number(r.booked),
    completed: Number(r.completed),
    cancelled: Number(r.cancelled),
    noShow: Number(r.no_show),
    phone: Number(r.phone),
    portal: Number(r.portal),
    direct: Number(r.direct),
    manual: Number(r.manual),
  }));
}

export async function byPhysician(
  ctx: PracticeContext,
  f: SeriesFilter,
): Promise<Breakdown> {
  const rows = (await db1.execute(sql`
    select m.id, m.display_name, m.specialty,
      count(a.id) filter (where a.status in ('booked','confirmed','completed'))::int as visits,
      count(a.id) filter (where a.status in ('cancelled','no_show'))::int as lost
    from tier1.members m
    left join tier1.appointments a
      on a.physician_id = m.id and a.practice_id = m.practice_id
     and a.starts_at between ${f.fromIso}::timestamptz and ${f.toIso}::timestamptz
    where m.practice_id = ${ctx.practiceId} and m.role = 'physician'
      ${f.specialty ? sql`and m.specialty = ${f.specialty}` : sql``}
      ${f.physicianId ? sql`and m.id = ${f.physicianId}` : sql``}
    group by m.id, m.display_name, m.specialty
    order by visits desc
  `)) as unknown as { id: string; display_name: string; visits: number; lost: number }[];
  return rows.map((r) => ({ key: r.id, label: r.display_name, value: r.visits, secondary: r.lost }));
}

export async function bySpecialty(
  ctx: PracticeContext,
  f: SeriesFilter,
): Promise<Breakdown> {
  const rows = (await db1.execute(sql`
    select coalesce(m.specialty, 'nespecificat') as specialty,
      count(a.id) filter (where a.status in ('booked','confirmed','completed'))::int as visits,
      count(a.id) filter (where a.status in ('cancelled','no_show'))::int as lost
    from tier1.appointments a
    join tier1.members m on m.id = a.physician_id
    where a.practice_id = ${ctx.practiceId}
      and a.starts_at between ${f.fromIso}::timestamptz and ${f.toIso}::timestamptz
      ${physicianScope(ctx, f)}
    group by 1 order by visits desc
  `)) as unknown as { specialty: string; visits: number; lost: number }[];
  return rows.map((r) => ({ key: r.specialty, label: r.specialty, value: r.visits, secondary: r.lost }));
}

export async function aiSeries(ctx: PracticeContext, f: SeriesFilter): Promise<AiPoint[]> {
  // ai_usage + voice_usage are practice-level (no physician column): the
  // doctor/specialty filter does not apply here and the UI says so.
  const ai = (await db1.execute(sql`
    select ${trunc(f, sql`created_at`)} as date,
      -- The doctor's assistant logs its own tasks since 0135 (#101); older
      -- rows are 'chat' (the reception's chat counted there too).
      count(*) filter (where task in ('chat', 'chat_escalated', 'assistant', 'assistant_escalated'))::int as chat,
      count(*) filter (where task = 'extract')::int as extract,
      count(*) filter (where task = 'form_draft')::int as form_draft,
      count(*) filter (where task = 'classify')::int as classify,
      coalesce(sum(input_tokens + output_tokens + cache_read_tokens + cache_write_tokens), 0)::bigint as tokens
    from tier1.ai_usage
    where practice_id = ${ctx.practiceId}
      and created_at between ${f.fromIso}::timestamptz and ${f.toIso}::timestamptz
    group by 1
  `)) as unknown as Record<string, number | string>[];
  const voice = (await db1.execute(sql`
    select ${trunc(f, sql`created_at`)} as date,
      coalesce(sum(audio_seconds) filter (where kind like 'stt%'), 0)::int as stt_seconds,
      coalesce(sum(characters) filter (where kind = 'tts'), 0)::int as tts_chars
    from tier1.voice_usage
    where practice_id = ${ctx.practiceId}
      and created_at between ${f.fromIso}::timestamptz and ${f.toIso}::timestamptz
    group by 1
  `)) as unknown as Record<string, number | string>[];
  const scribe = await runWithAuditedPracticeContext(
    ctx,
    { action: "draft.read", resourceTable: "tier2.note_drafts" },
    async (tx) =>
      (await tx.execute(sql`
        select ${trunc(f, sql`d.created_at`)} as date, count(*)::int as n
        from tier2.note_drafts d
        join tier2.visits v on v.id = d.visit_id
        where d.created_at between ${f.fromIso}::timestamptz and ${f.toIso}::timestamptz
          ${f.physicianId ? sql`and v.physician_id = ${f.physicianId}` : sql``}
        group by 1
      `)) as unknown as { date: string; n: number }[],
  );

  const map = new Map<string, AiPoint>();
  const get = (d: string) => {
    let p = map.get(d);
    if (!p) {
      p = { date: d, chat: 0, extract: 0, formDraft: 0, classify: 0, scribeDrafts: 0, sttMinutes: 0, ttsChars: 0, tokens: 0 };
      map.set(d, p);
    }
    return p;
  };
  for (const r of ai) {
    const p = get(String(r.date));
    p.chat = Number(r.chat);
    p.extract = Number(r.extract);
    p.formDraft = Number(r.form_draft);
    p.classify = Number(r.classify);
    p.tokens = Number(r.tokens);
  }
  for (const r of voice) {
    const p = get(String(r.date));
    p.sttMinutes = Math.round(Number(r.stt_seconds) / 60);
    p.ttsChars = Number(r.tts_chars);
  }
  for (const r of scribe) get(String(r.date)).scribeDrafts = Number(r.n);
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export async function receptionSeries(
  ctx: PracticeContext,
  f: SeriesFilter,
): Promise<ReceptionPoint[]> {
  const rows = (await db1.execute(sql`
    select ${trunc(f, sql`started_at`)} as date,
      count(*)::int as sessions,
      count(*) filter (where outcome = 'booked')::int as booked,
      count(*) filter (where outcome = 'rescheduled')::int as rescheduled,
      count(*) filter (where outcome = 'cancelled')::int as cancelled,
      count(*) filter (where outcome in ('escalated_urgent','escalated_human'))::int as escalated,
      count(*) filter (where outcome = 'abandoned')::int as abandoned
    from tier1.reception_session
    where practice_id = ${ctx.practiceId}
      and started_at between ${f.fromIso}::timestamptz and ${f.toIso}::timestamptz
    group by 1 order by 1
  `)) as unknown as Record<string, number | string>[];
  return rows.map((r) => ({
    date: String(r.date),
    sessions: Number(r.sessions),
    booked: Number(r.booked),
    rescheduled: Number(r.rescheduled),
    cancelled: Number(r.cancelled),
    escalated: Number(r.escalated),
    abandoned: Number(r.abandoned),
  }));
}

export async function revenueSeries(
  ctx: PracticeContext,
  f: SeriesFilter,
  scope: { isAdmin: boolean; physicianId: string },
): Promise<RevenuePoint[]> {
  // Physician scope = invoices tied to the physician's own appointments,
  // same split as financial.ts.
  const own = scope.isAdmin
    ? sql``
    : sql`and exists (select 1 from tier1.appointments a
         where a.id = i.appointment_id and a.physician_id = ${scope.physicianId})`;
  const filter = f.physicianId
    ? sql`and exists (select 1 from tier1.appointments a
         where a.id = i.appointment_id and a.physician_id = ${f.physicianId})`
    : f.specialty
      ? sql`and exists (select 1 from tier1.appointments a join tier1.members m on m.id = a.physician_id
         where a.id = i.appointment_id and m.specialty = ${f.specialty})`
      : sql``;
  const rows = (await db1.execute(sql`
    select ${trunc(f, sql`coalesce(i.issued_at, i.created_at)`)} as date,
      coalesce(sum(i.total_cents) filter (where i.status in ('issued','paid')), 0)::bigint as issued,
      coalesce(sum(i.total_cents) filter (where i.status = 'paid'), 0)::bigint as paid,
      count(*) filter (where i.status in ('issued','paid'))::int as n
    from tier1.invoices i
    where i.practice_id = ${ctx.practiceId}
      and coalesce(i.issued_at, i.created_at) between ${f.fromIso}::timestamptz and ${f.toIso}::timestamptz
      ${own} ${filter}
    group by 1 order by 1
  `)) as unknown as Record<string, number | string>[];
  return rows.map((r) => ({
    date: String(r.date),
    issuedCents: Number(r.issued),
    paidCents: Number(r.paid),
    invoices: Number(r.n),
  }));
}

export async function physiciansList(ctx: PracticeContext) {
  const rows = (await db1.execute(sql`
    select id, display_name, specialty from tier1.members
    where practice_id = ${ctx.practiceId} and role = 'physician'
    order by display_name
  `)) as unknown as { id: string; display_name: string; specialty: string | null }[];
  return rows.map((r) => ({ id: r.id, name: r.display_name, specialty: r.specialty }));
}
