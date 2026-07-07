-- ---------------------------------------------------------------------------
-- 0012: note drafts + visit processing-failure flag (TASK-039)
--
-- tier2.note_drafts holds the AI-extracted field values awaiting the
-- physician's per-field review (TASK-040). One draft per visit — the
-- pipeline is idempotent, replays upsert the same row. Field payload is the
-- sanitized ExtractionResult (src/lib/ai/extraction/extract.ts), keyed by
-- FormSchema field key; per-field confirmations land with TASK-040.
--
-- visits.processing_error: the "flag visit, preserve audio" channel for
-- pipeline failures (PRD § Edge Cases — Scribe pipeline). A flagged visit
-- keeps its status ('processing' — never silently reverted) so the sweep
-- semantics stay simple; the UI surfaces the message with the manual path.
-- ---------------------------------------------------------------------------

ALTER TABLE tier2.visits ADD COLUMN processing_error TEXT;

-- One transcript per visit. The Deepgram webhook (TASK-035) accumulates
-- per-chunk callbacks into a single row via ON CONFLICT (visit_id);
-- re-transcription updates in place (provenance in stt_meta) rather than
-- growing siblings.
ALTER TABLE tier2.transcripts
  ADD CONSTRAINT transcripts_visit_unique UNIQUE (visit_id);

CREATE TABLE tier2.note_drafts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id      UUID NOT NULL,
  practice_id   UUID NOT NULL,
  physician_id  UUID NOT NULL,
  transcript_id UUID REFERENCES tier2.transcripts(id),
  -- ExtractionResult: { [fieldKey]: { value, confidence, evidence, status } }
  fields        JSONB NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- One draft per visit; the composite FK pins the scoping tuple to the
  -- visit's (integrity-checked denormalization, as on recordings/transcripts).
  UNIQUE (visit_id),
  FOREIGN KEY (visit_id, practice_id, physician_id)
    REFERENCES tier2.visits (id, practice_id, physician_id)
    ON DELETE CASCADE
);

CREATE INDEX note_drafts_practice_idx ON tier2.note_drafts (practice_id);

CREATE TRIGGER note_drafts_set_updated_at
  BEFORE UPDATE ON tier2.note_drafts
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

-- RLS: clinical content — physician-scoped SELECT/INSERT/UPDATE, NO DELETE
-- (drafts are superseded by confirmation, never hard-deleted; mirrors
-- transcripts).
ALTER TABLE tier2.note_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.note_drafts FORCE  ROW LEVEL SECURITY;

CREATE POLICY note_drafts_physician_select ON tier2.note_drafts
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY note_drafts_physician_insert ON tier2.note_drafts
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
CREATE POLICY note_drafts_physician_update ON tier2.note_drafts
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );
