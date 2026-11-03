// Pure (no DB, no server-only), so scripts/demo/load-reference.ts can import it.

/** Reference tables that survive the reset (loaded from production, non-PHI). */
export const DEMO_KEEP_TABLES = new Set([
  "tier1.icd10_codes",
  "tier1.lab_tests",
  "tier1.medicines",
  "tier1.medicine_prices",
  "tier1.medicine_reimbursement",
  "tier1.medicine_rcp",
  "tier1.medicine_specialty_hint",
  "tier1.medicine_prescription_stats",
  "tier1.med_source_snapshot",
  "tier1.med_staging_raw",
  "tier1.med_sync_anomaly",
  "tier1.med_sync_run",
  "tier1.supplements",
  "tier1.platform_form_templates",
  "tier1.specialty",
  // The HG 1133 specialties and the Platform's switches (0143, #257): without
  // them no demo doctor may offer Teleconsultații after the nightly reset.
  "tier1.teleconsult_specialties",
  "tier1.competence",
  "tier1.terminology",
  "tier1.terminology_item",
  "tier1.voices",
  // Holds both system rows (practice_id NULL, kept) and cabinet rows
  // (deleted separately below).
  "tier1.document_template",
]);
