-- 0058: allow the uploading physician to delete their own lab documents
-- (0056 shipped without DELETE, mirroring lab_results; the Documente list now
-- has an explicit delete action). Same own-rows scoping as select/insert.
--
-- Deleting the metadata row is what revokes access — the blob becomes
-- unreachable instantly (nothing resolves storage paths except through this
-- table); the job of removing the bytes themselves is the caller's,
-- best-effort. Extracted lab_results keep their source_document_id (0057, no
-- FK): the VALUES are clinical record and must survive their source file.
-- Run as `postgres`.

CREATE POLICY lab_documents_delete_own ON tier2.lab_documents
  FOR DELETE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

GRANT DELETE ON tier2.lab_documents TO tier2_worker;
