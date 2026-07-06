# Redaction NER sidecar

spaCy `ro_core_news_lg` PERSON-entity service — layer 2 of the redaction
gate (TASK-036; PRD § Security). The Next.js app calls it through
`src/lib/ai/redaction/spacy-client.ts`, which **fails closed**: if this
service is unreachable, tier2 text does not reach any LLM.

- `POST /ner` `{ "text": "..." }` → `{ "entities": [{start, end, label}] }`
  (bearer auth, `Authorization: Bearer $REDACTION_TOKEN`)
- `GET /healthz` → liveness (no auth)
- No request logging, no docs endpoints — request bodies are PHI.

## Run locally

```bash
cd services/redaction
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # ~600 MB (model)
REDACTION_TOKEN=dev-token .venv/bin/uvicorn main:app --port 8080
curl -s -X POST localhost:8080/ner \
  -H "Authorization: Bearer dev-token" -H "Content-Type: application/json" \
  -d '{"text":"Pacientul Ion Popescu are 45 de ani."}'
```

Then in `.env.local`:

```
REDACTION_SERVICE_URL=http://localhost:8080
REDACTION_SERVICE_TOKEN=dev-token
```

## Deploy (EU only — GDPR)

**Fly.io (Dockerfile as-is):**

```bash
cd services/redaction
fly launch --name neuralmed-redaction --region fra --no-deploy   # accept generated fly.toml, internal_port 8080
fly secrets set REDACTION_TOKEN=$(openssl rand -hex 32)
fly deploy
```

Set `REDACTION_SERVICE_URL=https://neuralmed-redaction.fly.dev` and the
same token in Vercel env. Suggested sizing: `shared-cpu-2x` / 2 GB
(the model needs ~1.2 GB resident); `min_machines_running = 1` to avoid
cold model loads on the visit pipeline path.

**Modal (PRD Q2 default alternative):** wrap `main.py` in a Modal ASGI app
with `image = modal.Image.debian_slim().pip_install_from_requirements(...)`
and `region="eu-central-1"`. The FastAPI app is framework-agnostic — only
the entrypoint differs. Pick whichever account exists; Fly.io is fully
scripted above.
