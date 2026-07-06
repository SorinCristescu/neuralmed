# Redaction NER sidecar (TASK-036, PRD § Open Questions Q2).
#
# Tiny FastAPI service around spaCy `ro_core_news_lg`: POST /ner {text} →
# PERSON entity spans. Stateless, no logging of text (PHI), bearer-token
# auth. Deployed in the EU (Fly.io `fra` or Modal eu-central — see
# README.md); the Next.js side calls it via src/lib/ai/redaction/spacy-client.ts.

import hmac
import os

import spacy
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

TOKEN = os.environ.get("REDACTION_TOKEN", "")

nlp = spacy.load(
    "ro_core_news_lg",
    # NER only — tagger/parser/lemmatizer are dead weight per request.
    disable=["tagger", "parser", "attribute_ruler", "lemmatizer"],
)

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


# Auth runs in MIDDLEWARE — before routing and body validation, so an
# unauthenticated request never has its (PHI) body parsed or echoed.
@app.middleware("http")
async def require_auth(request: Request, call_next):
    if request.url.path != "/healthz":
        if not TOKEN:
            return JSONResponse(status_code=500, content={"detail": "misconfigured"})
        auth = request.headers.get("authorization", "")
        try:
            authorized = hmac.compare_digest(auth, f"Bearer {TOKEN}")
        except TypeError:
            authorized = False
        if not authorized:
            return JSONResponse(status_code=401, content={"detail": "unauthorized"})
    return await call_next(request)


# Pydantic's default 422 echoes the offending input — the input is PHI.
@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": "invalid request"})


class NerRequest(BaseModel):
    text: str = Field(min_length=1, max_length=200_000)


class Entity(BaseModel):
    start: int
    end: int
    label: str


class NerResponse(BaseModel):
    entities: list[Entity]


@app.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok", "model": "ro_core_news_lg"}


@app.post("/ner", response_model=NerResponse)
def ner(body: NerRequest) -> NerResponse:
    doc = nlp(body.text)
    return NerResponse(
        entities=[
            Entity(start=ent.start_char, end=ent.end_char, label="PERSON")
            for ent in doc.ents
            # ro_core_news_lg tags persons as PERSON; keep the filter server-
            # side so the payload stays minimal.
            if ent.label_ == "PERSON"
        ]
    )
