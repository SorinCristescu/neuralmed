// Per-practice rules for WHEN and HOW patient forms go out.
//
// Pure, no DB, no server-only: the defensive reader lives beside the domain it
// describes (the `triageSettingsFrom` / `recallMonthsFrom` pattern) so a cron,
// a server action and a test all read a stored blob the same way.
//
// ⚠️ WHAT IS CONFIGURABLE, AND WHAT IS NOT. A practice chooses the timing and
// the channel. It cannot switch a REQUIRED consent off: the assignment engine
// (features/onboarding/rules.ts) decides which consents are owed from the law
// and the patient's record, not from a preference, and a cabinet that disabled
// GDPR consent would be processing patient data with no lawful basis while the
// product quietly let it. Non-consent forms are optional and may be silenced.
//
// ⚠️ NO DEDICATED TABLE, deliberately. rules.ts already IS the rule table for
// "which forms"; a second store saying the same thing in different words is
// how the two drift. This is only "when and by what route".

// E-mail is the only route: there is no WhatsApp (ADR-0002). A "whatsapp"
// stored by an older version is dropped on read.
export type DispatchChannel = "email";

/** The kinds a practice can time separately. `consent` cannot be disabled. */
export const DISPATCHABLE_KINDS = ["consent", "previsit_intake", "admin_doc"] as const;
export type DispatchableKind = (typeof DISPATCHABLE_KINDS)[number];

export type KindDispatchRule = {
  /** Non-consent kinds only; a consent rule is always enabled. */
  enabled: boolean;
  channels: DispatchChannel[];
  /** Send this long after the patient/appointment was registered. 0 = at once. */
  afterRegistrationHours: number;
  /** Nudge again this long before the appointment. 0 = never. */
  beforeAppointmentHours: number;
};

export type FormDispatchSettings = {
  kinds: Record<DispatchableKind, KindDispatchRule>;
  /** How long an invitation link stays usable. */
  invitationTtlDays: number;
};

// Defaults chosen to be defensible rather than clever: consents go out
// immediately (they gate the visit and the patient has just agreed to be
// contacted), the intake a couple of hours later so the two messages do not
// arrive together, and both are nudged the evening before.
export const DEFAULT_DISPATCH: FormDispatchSettings = {
  kinds: {
    consent: {
      enabled: true,
      channels: ["email"],
      afterRegistrationHours: 0,
      beforeAppointmentHours: 24,
    },
    previsit_intake: {
      enabled: true,
      channels: ["email"],
      afterRegistrationHours: 2,
      beforeAppointmentHours: 24,
    },
    admin_doc: {
      enabled: false,
      channels: ["email"],
      afterRegistrationHours: 24,
      beforeAppointmentHours: 0,
    },
  },
  invitationTtlDays: 14,
};

const MAX_HOURS = 720; // 30 days — beyond this a "reminder" is a new contact
const MAX_TTL_DAYS = 90;

function clampHours(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? Math.round(value) : Number.NaN;
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(n, MAX_HOURS);
}

function readChannels(value: unknown, fallback: DispatchChannel[]): DispatchChannel[] {
  if (!Array.isArray(value)) return fallback;
  const allowed = value.filter(
    (c): c is DispatchChannel => c === "email",
  );
  // An empty channel list would mean "send by no route", which is a silent
  // no-op dressed as configuration. Disabling is what `enabled` is for.
  return allowed.length > 0 ? [...new Set(allowed)] : fallback;
}

/** Read stored settings defensively — anything malformed falls back. */
export function dispatchSettingsFrom(settings: unknown): FormDispatchSettings {
  const raw =
    settings && typeof settings === "object"
      ? ((settings as Record<string, unknown>).formDispatch as unknown)
      : null;
  const stored = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const storedKinds =
    stored.kinds && typeof stored.kinds === "object"
      ? (stored.kinds as Record<string, unknown>)
      : {};

  const kinds = {} as Record<DispatchableKind, KindDispatchRule>;
  for (const kind of DISPATCHABLE_KINDS) {
    const fallback = DEFAULT_DISPATCH.kinds[kind];
    const entry =
      storedKinds[kind] && typeof storedKinds[kind] === "object"
        ? (storedKinds[kind] as Record<string, unknown>)
        : {};
    kinds[kind] = {
      // 🔴 A consent rule is enabled whatever is stored. Even if a row said
      // false — hand-edited, migrated, or written before this rule existed —
      // consents still go out.
      enabled:
        kind === "consent"
          ? true
          : // Absent means "not configured", which must fall back to THIS
            // kind's default — admin_doc ships off, so treating undefined as
            // enabled would start sending a form nobody asked for.
            typeof entry.enabled === "boolean"
            ? entry.enabled
            : fallback.enabled,
      channels: readChannels(entry.channels, fallback.channels),
      afterRegistrationHours: clampHours(
        entry.afterRegistrationHours,
        fallback.afterRegistrationHours,
      ),
      beforeAppointmentHours: clampHours(
        entry.beforeAppointmentHours,
        fallback.beforeAppointmentHours,
      ),
    };
  }

  const ttl =
    typeof stored.invitationTtlDays === "number"
      ? Math.round(stored.invitationTtlDays)
      : Number.NaN;

  return {
    kinds,
    invitationTtlDays: Number.isFinite(ttl)
      ? Math.min(Math.max(ttl, 1), MAX_TTL_DAYS)
      : DEFAULT_DISPATCH.invitationTtlDays,
  };
}
