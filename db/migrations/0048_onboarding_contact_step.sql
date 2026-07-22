-- Onboarding reshaped into 4 steps: Date cabinet → Adresă/Telefon/Email
-- (new 'contact') → Echipă → Program și servicii. The standalone 'forms'
-- step is retired (forms are added later from the dashboard). Legacy rows
-- sitting on 'forms' move forward to 'operational' (they already passed team).

ALTER TABLE tier1.practices
  DROP CONSTRAINT IF EXISTS practices_onboarding_state_check;

UPDATE tier1.practices
  SET onboarding_state = 'operational'
  WHERE onboarding_state = 'forms';

ALTER TABLE tier1.practices
  ADD CONSTRAINT practices_onboarding_state_check
  CHECK (onboarding_state IN ('created','contact','team','operational','active'));
