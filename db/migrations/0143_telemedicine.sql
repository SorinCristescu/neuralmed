-- 0143: Telemedicina, the foundation (ticket #250, plan docs/plans/telemedicina.md).
--
-- tier1.teleconsult_specialties: the specialties in which Teleconsultații may
-- be given, from HG 1133/2022, Anexa 1, art. 2 (51 entries, read on
-- legislatie.just.ro on 2 Nov 2026). One row per catalogue code: «Hematologie
-- pediatrică» and «Oncologie pediatrică» share onco_hematologie_pediatrica,
-- so 50 rows. The Platform keeps two switches per row:
--   enabled          off pauses the specialty for every cabinet;
--   in_person_first  the future art. 30¹² rule — a new patient sees the
--                    doctor in the cabinet before any Teleconsultație.
--
-- practices.telemedicine_enabled: the cabinet's admin turned it on alone (no
-- Platform approval, Q-A1), ticking that the cabinet is an authorised medical
-- unit; who and when are kept with it.
-- members.teleconsult_enabled: the admin picked this doctor;
-- members.teleconsult_test_passed_at: their test call passed (Q-A7).
-- visit_types.modality: an in-cabinet or a video visit type (Q-A4); a video
-- one always has a price above zero (Q-P4).
-- member_availability.modality: the interval serves the cabinet, video, or
-- both (Q-A3). Every existing interval stays in the cabinet.
-- appointments.modality: copied from the visit type when booked.
--
-- Additive and idempotent. Run as `postgres`, demo first, then production.

BEGIN;

CREATE TABLE IF NOT EXISTS tier1.teleconsult_specialties (
  specialty_code   TEXT        PRIMARY KEY REFERENCES tier1.specialty(code),
  -- The name(s) as HG 1133 writes them, and their letter(s) in art. 2.
  hg_name          TEXT        NOT NULL,
  hg_letter        TEXT        NOT NULL,
  enabled          BOOLEAN     NOT NULL DEFAULT TRUE,
  in_person_first  BOOLEAN     NOT NULL DEFAULT FALSE,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by       TEXT
);

INSERT INTO tier1.teleconsult_specialties (specialty_code, hg_name, hg_letter) VALUES
  ('anatomie_patologica',          'Anatomie patologică', 'a'),
  ('alergologie',                  'Alergologie și imunologie clinică', 'b'),
  ('boli_infectioase',             'Boli infecțioase', 'c'),
  ('cardiologie',                  'Cardiologie', 'd'),
  ('cardiologie_pediatrica',       'Cardiologie pediatrică', 'e'),
  ('chirurgie_cardiovasculara',    'Chirurgie cardiovasculară', 'f'),
  ('chirurgie_generala',           'Chirurgie generală', 'g'),
  ('chirurgie_omf',                'Chirurgie orală și maxilo-facială', 'h'),
  ('chirurgie_pediatrica',         'Chirurgie pediatrică', 'i'),
  ('chirurgie_plastica',           'Chirurgie plastică estetică și microchirurgie reconstructivă', 'j'),
  ('chirurgie_toracica',           'Chirurgie toracică', 'k'),
  ('chirurgie_vasculara',          'Chirurgie vasculară', 'l'),
  ('dermatovenerologie',           'Dermatovenerologie', 'm'),
  ('diabet',                       'Diabet zaharat, nutriție și boli metabolice', 'n'),
  ('endocrinologie',               'Endocrinologie', 'o'),
  ('gastroenterologie',            'Gastroenterologie', 'p'),
  ('gastroenterologie_pediatrica', 'Gastroenterologie pediatrică', 'q'),
  ('genetica_medicala',            'Genetică medicală', 'r'),
  ('geriatrie',                    'Geriatrie și gerontologie', 's'),
  ('hematologie',                  'Hematologie', 'ș'),
  ('onco_hematologie_pediatrica',  'Hematologie pediatrică; Oncologie pediatrică', 't, jj'),
  ('medicina_familie',             'Medicină de familie', 'ț'),
  ('medicina_interna',             'Medicină internă', 'u'),
  ('medicina_laborator',           'Medicină de laborator', 'v'),
  ('medicina_muncii',              'Medicina muncii', 'w'),
  ('medicina_nucleara',            'Medicină nucleară', 'x'),
  ('medicina_sportiva',            'Medicină sportivă', 'y'),
  ('medicina_urgenta',             'Medicină de urgență', 'z'),
  ('nefrologie',                   'Nefrologie', 'aa'),
  ('nefrologie_pediatrica',        'Nefrologie pediatrică', 'bb'),
  ('neonatologie',                 'Neonatologie', 'cc'),
  ('neurologie',                   'Neurologie', 'dd'),
  ('neurochirurgie',               'Neurochirurgie', 'ee'),
  ('neurologie_pediatrica',        'Neurologie pediatrică', 'ff'),
  ('obstetrica_ginecologie',       'Obstetrică-ginecologie', 'gg'),
  ('oftalmologie',                 'Oftalmologie', 'hh'),
  ('oncologie_medicala',           'Oncologie medicală', 'ii'),
  ('ortopedie_pediatrica',         'Ortopedie pediatrică', 'kk'),
  ('ortopedie_traumatologie',      'Ortopedie și traumatologie', 'll'),
  ('orl',                          'Otorinolaringologie', 'mm'),
  ('pediatrie',                    'Pediatrie', 'nn'),
  ('pneumologie',                  'Pneumologie', 'oo'),
  ('pneumologie_pediatrica',       'Pneumologie pediatrică', 'pp'),
  ('psihiatrie',                   'Psihiatrie', 'qq'),
  ('psihiatrie_pediatrica',        'Psihiatrie pediatrică', 'rr'),
  ('radiologie_imagistica',        'Radiologie imagistică medicală', 'ss'),
  ('radioterapie',                 'Radioterapie', 'șș'),
  ('recuperare_medicala',          'Reabilitare medicală', 'tt'),
  ('reumatologie',                 'Reumatologie', 'țț'),
  ('urologie',                     'Urologie', 'uu')
ON CONFLICT (specialty_code) DO NOTHING;

ALTER TABLE tier1.practices
  ADD COLUMN IF NOT EXISTS telemedicine_enabled    BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS telemedicine_enabled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS telemedicine_enabled_by TEXT;

ALTER TABLE tier1.members
  ADD COLUMN IF NOT EXISTS teleconsult_enabled        BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS teleconsult_test_passed_at TIMESTAMPTZ;

ALTER TABLE tier1.visit_types
  ADD COLUMN IF NOT EXISTS modality TEXT NOT NULL DEFAULT 'office';
ALTER TABLE tier1.member_availability
  ADD COLUMN IF NOT EXISTS modality TEXT NOT NULL DEFAULT 'office';
ALTER TABLE tier1.appointments
  ADD COLUMN IF NOT EXISTS modality TEXT NOT NULL DEFAULT 'office';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'visit_types_modality_check') THEN
    ALTER TABLE tier1.visit_types ADD CONSTRAINT visit_types_modality_check
      CHECK (modality IN ('office', 'video'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'visit_types_video_price_check') THEN
    ALTER TABLE tier1.visit_types ADD CONSTRAINT visit_types_video_price_check
      CHECK (modality <> 'video' OR price_cents > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'member_availability_modality_check') THEN
    ALTER TABLE tier1.member_availability ADD CONSTRAINT member_availability_modality_check
      CHECK (modality IN ('office', 'video', 'both'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'appointments_modality_check') THEN
    ALTER TABLE tier1.appointments ADD CONSTRAINT appointments_modality_check
      CHECK (modality IN ('office', 'video'));
  END IF;
END $$;

COMMIT;
