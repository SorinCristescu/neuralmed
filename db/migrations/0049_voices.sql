-- Assistant voice catalog (platform reference data). Moves the ElevenLabs
-- voice list out of code into a table the superAdmin manages from
-- Platform → Baze de date → Voci. Voice IDs are non-secret ElevenLabs
-- identifiers; only ELEVENLABS_API_KEY is secret. assistant_config.voice_id
-- (per doctor) references voice_id here — usage counts join on it.

CREATE TABLE tier1.voices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  voice_id VARCHAR(64) NOT NULL UNIQUE,        -- ElevenLabs voice id
  name VARCHAR(80) NOT NULL,
  gender VARCHAR(10) NOT NULL CHECK (gender IN ('female','male')),
  description VARCHAR(255) NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO tier1.voices (voice_id, name, gender, description, sort_order) VALUES
  ('3z9q8Y7plHbvhDZehEII', 'Antonia',  'female', 'blândă, caldă și drăgălașă',        1),
  ('RjgBjNgGkuZd49zyCxIq', 'Corina',   'female', 'caldă și energică',                 2),
  ('4zwat5xS9O6SetLUEbxv', 'Delia',    'female', 'veselă, sigură pe ea, ton de radio', 3),
  ('cD1j5eDqipyIUMIi7Q5e', 'Lara',     'female', 'catifelată, caldă și romantică',    4),
  ('Qweusd8gxjdsP8dWKMSG', 'Stela',    'female', 'caldă, elegantă și captivantă',     5),
  ('KxGkxCicfy28RgQTZuHk', 'Oana',     'female', 'dinamică, clară și captivantă',     6),
  ('kZXTQfulCLOSFsxuZQHx', 'Gabriela', 'female', 'clară și încurajatoare',            7),
  ('JU0J0uWqRHcz1YZUVXTE', 'Ema',      'female', 'informativă și antrenantă',         8),
  ('PvygL1nEyjP7sCIim0uS', 'Luisa',    'female', 'calmă, clară și cumpătată',         9),
  ('qjGjxc5szbbTGfofS1qy', 'Sonia',    'female', 'convingătoare, clară și serioasă', 10),
  ('Afxxrb2r4Nsfy8oq3Z4j', 'Gena',     'female', 'entuziastă și fluidă, de podcast',  11),
  ('mvZezAIGE2fgMC9TrlZj', 'Ama',      'female', 'caldă, expresivă și naturală',      12),
  ('0okaJWIq26j9LWMEOE8N', 'Daniel',   'male',   'voce de media',                     13),
  ('xHIzJ4zBhlGcvJscsdON', 'Alex',     'male',   'gravă, antrenantă și misterioasă',  14),
  ('sGcPNcpR5PikknzyXcy7', 'Cristi',   'male',   'gravă și antrenantă',               15),
  ('t4BC7dZYcd5rQUJlgolT', 'Andrei',   'male',   'narator de audiobook',              16),
  ('bgVGH727uJ1Qj9P9egUj', 'Mihai',    'male',   'inspiră încredere',                 17),
  ('45t3U5gXWlSThFuWK0Tu', 'Lid',      'male',   'voce masculină moderat gravă',      18),
  ('Fz5f9ouyMrCdFUEJGpA1', 'Mihai (rețele sociale)', 'male', 'naturală, pentru rețele sociale', 19),
  ('NKQBjfoAhInP7Bjx6P7l', 'Bogdan',   'male',   'știri TV',                          20),
  ('8QdBGRwn9G5tpGGTOaOe', 'Vlad',     'male',   'sigură pe ea, gravă și entuziastă', 21),
  ('jYTnaUiO0yq8mgBlAL89', 'Răzvan',   'male',   'podcast și știri',                  22),
  ('h3aQ5g69oxB0wpernpfx', 'Ciprian',  'male',   'prietenoasă și reflexivă',          23);
