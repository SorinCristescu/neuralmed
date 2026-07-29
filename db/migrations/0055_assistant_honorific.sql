-- 0055: how the assistant addresses the doctor.
--
-- Romanian medical address is gendered ("Domnule doctor" / "Doamnă doctor"),
-- and NOTHING in the schema records gender: members has display_name and
-- specialty, nothing else. Guessing it from a first name would misaddress
-- real people, so this is a stated preference rather than an inference — the
-- doctor picks it in Profil → Asistent, and 'none' (the default) keeps the
-- greeting neutral.
--
-- Lives on assistant_config because it is exactly that: a per-member setting
-- for how the assistant talks to them.
-- Run as `postgres`.

ALTER TABLE tier1.assistant_config
  ADD COLUMN honorific VARCHAR(10) NOT NULL DEFAULT 'none'
    CHECK (honorific IN ('none', 'domn', 'doamna'));
