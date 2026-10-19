# Agent hub — the always-on WebSocket relay between the App and the clinic
# workstation agents (docs/cnas-agent-protocol.md). Env from the host
# (AGENT_JWT_SECRET, AGENT_HUB_SECRET, APP_URL, PORT), never baked in.
# Build from the REPO ROOT: the hub imports src/lib/agent/token.ts.
#   docker build -f services/agent-hub/Dockerfile .

FROM node:24-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm install --no-save tsx

COPY tsconfig.json ./
COPY services/agent-hub ./services/agent-hub
COPY src/lib/agent/token.ts ./src/lib/agent/token.ts

EXPOSE 8082
CMD ["node", "--import", "tsx", "services/agent-hub/index.ts"]
