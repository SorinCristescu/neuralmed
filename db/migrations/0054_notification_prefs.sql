-- 0054: tier1.notification_prefs. Per-MEMBER routing of notification types to
-- channels (in-app / push / spoken). Non-PHI: type names and booleans, never
-- clinical content. One row per member, created lazily on first save — a
-- member with no row gets DEFAULT_PREFS from code, the same posture as
-- assistant_config (0037).
--
-- A single jsonb blob, not a column per (type × channel): the matrix is 7×3
-- today and grows with every new notification type, it is always read whole
-- and written whole (one Salvează saves the matrix), and no flag is ever
-- filtered on in SQL — the push fan-out looks prefs up BY member id and
-- filters in code, so nothing here needs an index. Defaults live in code
-- (DEFAULT_PREFS), not in column defaults, so a member who saved before a new
-- notification type existed silently inherits that type's default instead of
-- needing a backfill.
--
-- tier1, no RLS (app-scoped tier1_worker role); every read/write is scoped to
-- ctx.memberId in the actions layer. GRANTs come from ALTER DEFAULT PRIVILEGES
-- in 0001. Run as `postgres`.

CREATE TABLE tier1.notification_prefs (
  member_id  UUID PRIMARY KEY REFERENCES tier1.members(id) ON DELETE CASCADE,
  prefs      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER notification_prefs_set_updated_at
  BEFORE UPDATE ON tier1.notification_prefs
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
