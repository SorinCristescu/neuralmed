-- 0141: medicines picked while recording (ticket #179, 7.13 b).
--
-- During a recording the physician can search the nomenclator („Caută
-- medicament”) and save a medicine on the visit. The rows survive a page
-- reload; when the pipeline saves the draft, they are merged with the
-- scribe's extracted medication lines (src/features/scribe/medication-picks.ts),
-- once each. Picks are accepted only while the visit is in_progress, so the
-- merge never races a late pick.
--
-- Scoped like tier2.visit_note_field (0062): practice AND physician, through
-- the visits scope FK. No DELETE: removing a pick sets removed_at.
-- Additive and idempotent. Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier2.visit_medication_pick (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id     UUID NOT NULL,
  practice_id  UUID NOT NULL,
  physician_id UUID NOT NULL,
  cim_code     TEXT,                         -- tier1.medicines; checked by the writer
  drug         TEXT NOT NULL CHECK (length(btrim(drug)) > 0),
  dose         TEXT,
  frequency    TEXT,
  duration     TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at   TIMESTAMPTZ,
  FOREIGN KEY (visit_id, practice_id, physician_id)
    REFERENCES tier2.visits (id, practice_id, physician_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS visit_medication_pick_visit_idx
  ON tier2.visit_medication_pick (visit_id) WHERE removed_at IS NULL;

ALTER TABLE tier2.visit_medication_pick ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.visit_medication_pick FORCE  ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'tier2' AND tablename = 'visit_medication_pick' AND policyname = 'visit_medication_pick_select') THEN
    CREATE POLICY visit_medication_pick_select ON tier2.visit_medication_pick
      FOR SELECT TO tier2_worker
      USING (
        practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
        AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'tier2' AND tablename = 'visit_medication_pick' AND policyname = 'visit_medication_pick_insert') THEN
    CREATE POLICY visit_medication_pick_insert ON tier2.visit_medication_pick
      FOR INSERT TO tier2_worker
      WITH CHECK (
        practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
        AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'tier2' AND tablename = 'visit_medication_pick' AND policyname = 'visit_medication_pick_update') THEN
    CREATE POLICY visit_medication_pick_update ON tier2.visit_medication_pick
      FOR UPDATE TO tier2_worker
      USING (
        practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
        AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
      )
      WITH CHECK (
        practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
        AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
      );
  END IF;
END $$;
