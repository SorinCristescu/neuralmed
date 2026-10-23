-- 0110: the Canal «direct» (spec #1, D7; ticket #10).
--
-- A patient who walks in without an appointment («Pacient sosit») gets one
-- on the spot. It is told apart from a calendar booking ('staff') so the
-- reports can count the patients who come without an appointment.

ALTER TABLE tier1.appointments DROP CONSTRAINT appointments_channel_check;
ALTER TABLE tier1.appointments ADD CONSTRAINT appointments_channel_check
  CHECK (channel IN ('whatsapp','phone_ai','staff','portal','direct'));
