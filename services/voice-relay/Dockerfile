# Voice relay — the always-on Twilio Media Streams host (spec §20).
# Runs via tsx like `npm run voice:relay`; env comes from the host
# (VOICE_TURN_URL, VOICE_RELAY_SECRET, ELEVENLABS_*, PORT), never baked in.
# Build from the REPO ROOT: the relay imports src/lib and src/features.
#   docker build -f services/voice-relay/Dockerfile .

FROM node:24-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm install --no-save tsx

# Only what the relay imports — not the whole Next app.
COPY tsconfig.json ./
COPY services/voice-relay ./services/voice-relay
COPY src/features/voice ./src/features/voice
COPY src/lib ./src/lib

EXPOSE 8081
# SIGTERM triggers the in-process graceful drain (finish live calls, then
# exit) — give the container a stop grace period >= the 5-minute drain cap.
CMD ["node", "--import", "tsx", "services/voice-relay/index.ts"]
