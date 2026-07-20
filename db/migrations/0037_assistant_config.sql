-- 0037: tier1.assistant_config (TASK-099, assistant spec §3.5). Per-MEMBER
-- (physician) configuration of the doctor-facing assistant — non-PHI: a
-- chosen name, an ElevenLabs voice id, the activation mode, and the
-- spoken-PHI opt-in (🟣 one-time setup). One row per member.
--
-- tier1, no RLS (app-scoped role); reads/writes are member-filtered in code
-- — config is personal, and the actions layer scopes to ctx.memberId.

CREATE TABLE tier1.assistant_config (
  member_id       UUID PRIMARY KEY REFERENCES tier1.members(id) ON DELETE CASCADE,
  assistant_name  VARCHAR(40) NOT NULL DEFAULT 'NeuralMed',
  voice_id        VARCHAR(64),                 -- ElevenLabs voice; NULL = default
  activation_mode VARCHAR(20) NOT NULL DEFAULT 'push_to_talk'
    CHECK (activation_mode IN ('push_to_talk', 'continuous')),
  spoken_phi      BOOLEAN NOT NULL DEFAULT FALSE, -- clinical answers aloud (opt-in)
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER assistant_config_set_updated_at
  BEFORE UPDATE ON tier1.assistant_config
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();
