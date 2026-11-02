import { sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { APP_TIMEZONE } from "@/lib/datetime";

// Per-physician slot engine (TASK-046, FR-018). Generates bookable slots from
// each eligible physician's weekly availability (tier1.member_availability) and
// the visit type's duration, minus that physician's time off and their live
// appointments. Appointments are tier1 (non-PHI) and tier1 has no FORCE RLS —
// so every query scopes by practiceId, which the caller passes from the
// authenticated context.
//
// Availability is stored as (weekday, local TIME) with no zone; slots are real
// instants. The whole grid is therefore built in SQL with `AT TIME ZONE`, so
// the local working hours map to the correct UTC instants across DST
// transitions. The practice timezone comes from practices.settings.timezone
// (Romania → APP_TIMEZONE default). (A local time inside the spring-forward
// gap would be rolled forward to a valid instant by Postgres; irrelevant for
// Bucharest business hours, which never touch the 03:00–04:00 gap.)

// Cap the search window so generate_series can't be handed an unbounded range.
const MAX_WINDOW_DAYS = 62;

export type Slot = {
  physicianId: string;
  physicianName: string;
  visitTypeId: string;
  startsAt: string; // ISO 8601 instant
  endsAt: string;
};

export async function listSlots(params: {
  practiceId: string;
  visitTypeId: string;
  from: Date | string;
  to: Date | string;
  physicianId?: string;
}): Promise<Slot[]> {
  const from = new Date(params.from);
  const to = new Date(params.to);
  // Surface bad input rather than reading it as "no availability".
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new Error("listSlots: from/to must be valid dates");
  }
  // Past slots are never bookable, so the effective window starts at now().
  // Clamp here so a legitimate past `from` (e.g. a calendar view starting at
  // the beginning of the current period) doesn't trip the window guard on its
  // pre-clamp span — the guard measures the window we actually generate.
  const effectiveFrom = new Date(Math.max(from.getTime(), Date.now()));
  if (!(effectiveFrom < to)) return [];
  const spanDays = (to.getTime() - effectiveFrom.getTime()) / 86_400_000;
  if (spanDays > MAX_WINDOW_DAYS) {
    throw new Error(
      `listSlots window too large (${Math.ceil(spanDays)}d > ${MAX_WINDOW_DAYS}d)`,
    );
  }
  const fromIso = effectiveFrom.toISOString();
  const toIso = to.toISOString();
  const physicianId = params.physicianId ?? null;

  const rows = (await db1.execute(sql`
    with vt as (
      select vt.id, vt.duration_min, vt.specialty, vt.practice_id, vt.modality,
             -- NULLIF so an empty-string setting falls back to the default
             -- rather than reaching AT TIME ZONE (which would raise on '').
             coalesce(nullif(p.settings->>'timezone', ''), ${APP_TIMEZONE}) as tz
      from tier1.visit_types vt
      join tier1.practices p on p.id = vt.practice_id
      where vt.id = ${params.visitTypeId}
        and vt.practice_id = ${params.practiceId}
        and vt.active
    ),
    docs as (
      select m.id, m.display_name
      from tier1.members m, vt
      where m.practice_id = ${params.practiceId}
        and m.role = 'physician'
        -- A suspended physician takes no new bookings (#178).
        and m.status = 'active'
        and m.specialty = vt.specialty
        and (${physicianId}::uuid is null or m.id = ${physicianId}::uuid)
    ),
    days as (
      -- Local calendar days spanning the window (±1 day of slack for the tz
      -- edges); trimmed back to the exact instant bounds in the final WHERE.
      select gd::date as day, extract(isodow from gd)::int - 1 as weekday
      from vt,
        generate_series(
          date_trunc('day', (${fromIso}::timestamptz at time zone vt.tz)) - interval '1 day',
          date_trunc('day', (${toIso}::timestamptz at time zone vt.tz)) + interval '1 day',
          interval '1 day'
        ) gd
    ),
    windows as (
      select docs.id as member_id, docs.display_name,
             ((days.day + a.start_time) at time zone vt.tz) as win_start,
             ((days.day + a.end_time)   at time zone vt.tz) as win_end,
             vt.duration_min
      from days
      cross join vt
      join tier1.member_availability a on a.weekday = days.weekday
        -- An interval serves the cabinet, video or both (#252, Q-A3).
        and (a.modality = 'both' or a.modality = vt.modality)
      join docs on docs.id = a.member_id
    ),
    grid as (
      select w.member_id, w.display_name,
             gs as starts_at,
             gs + make_interval(mins => w.duration_min) as ends_at
      from windows w
      cross join lateral generate_series(
        w.win_start,
        w.win_end - make_interval(mins => w.duration_min),
        make_interval(mins => w.duration_min)
      ) gs
    )
    select g.member_id as physician_id,
           g.display_name as physician_name,
           g.starts_at, g.ends_at
    from grid g
    -- fromIso is already clamped to >= now() in JS; keep the SQL now() guard so
    -- a slot that lapses between JS and query execution is still excluded.
    where g.starts_at >= greatest(now(), ${fromIso}::timestamptz)
      and g.ends_at <= ${toIso}::timestamptz
      and not exists (
        select 1 from tier1.member_time_off t
        where t.member_id = g.member_id
          and tstzrange(t.starts_at, t.ends_at) && tstzrange(g.starts_at, g.ends_at)
      )
      and not exists (
        select 1 from tier1.appointments ap
        where ap.physician_id = g.member_id
          and ap.status <> 'cancelled'
          and tstzrange(ap.starts_at, ap.ends_at) && tstzrange(g.starts_at, g.ends_at)
      )
    order by g.starts_at, physician_name
  `)) as unknown as {
    physician_id: string;
    physician_name: string;
    starts_at: string | Date;
    ends_at: string | Date;
  }[];

  return rows.map((r) => ({
    physicianId: r.physician_id,
    physicianName: r.physician_name,
    visitTypeId: params.visitTypeId,
    startsAt: new Date(r.starts_at).toISOString(),
    endsAt: new Date(r.ends_at).toISOString(),
  }));
}
