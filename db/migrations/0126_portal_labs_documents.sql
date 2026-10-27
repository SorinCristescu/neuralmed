-- 0126: the Fișa in the portal shows the lab results and the documents
-- (ticket #91, spec #66).
--
--   lab_results_select_portal   every account that sees the Pacient reads the
--                               results a Medic CONFIRMED, from the cabinets
--                               that Pacient attends. A draft (extracted or
--                               typed, not yet confirmed) stays the Medic's:
--                               the confirmation is the 🔴 human gate (0042).
--
--   lab_documents_select_portal NARROWED. Since 0070 the portal could read
--                               every kind of tier2.lab_documents row of its
--                               Pacienți: lab bulletins and imaging before a
--                               Medic looked at them, external letters, legacy
--                               records. The portal shows what the cabinet
--                               ISSUED (scrisori, trimiteri, adeverințe: kind
--                               issued_document, signed and frozen) and the
--                               Pacient's own uploads. Nothing in the portal
--                               read the other kinds; nothing changes for the
--                               cabinet's policies.
--
-- Run as `postgres`.

DROP POLICY IF EXISTS lab_results_select_portal ON tier2.lab_results;
CREATE POLICY lab_results_select_portal ON tier2.lab_results
  FOR SELECT TO tier2_worker
  USING (
    status = 'confirmed'
    AND tier2.portal_patient_at_practice(patient_id, practice_id)
  );

DROP POLICY IF EXISTS lab_documents_select_portal ON tier2.lab_documents;
CREATE POLICY lab_documents_select_portal ON tier2.lab_documents
  FOR SELECT TO tier2_worker
  USING (
    patient_id IN (SELECT tier2.portal_patient_ids())
    AND (
      kind = 'issued_document'
      OR (kind = 'patient_upload' AND source = 'patient_portal')
    )
  );
