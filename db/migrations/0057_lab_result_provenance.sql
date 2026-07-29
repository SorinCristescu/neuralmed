-- 0057: provenance link from an extracted lab value to the uploaded document
-- it was read from (0056). NULL for manually-entered values.
--
-- Doubles as the extraction job's idempotency guard: a retried Inngest run
-- checks "any results already citing this document?" before inserting, so a
-- crash between insert and completion cannot duplicate a bulletin's values.
-- No FK — lab_documents rows and results have independent lifecycles, and a
-- dangling provenance id merely means "the source file is gone", which the
-- record survives.
-- Run as `postgres`.

ALTER TABLE tier2.lab_results
  ADD COLUMN source_document_id UUID;

CREATE INDEX lab_results_source_document_idx
  ON tier2.lab_results (source_document_id)
  WHERE source_document_id IS NOT NULL;
