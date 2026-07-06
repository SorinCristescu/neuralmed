FROM python:3.12-slim

WORKDIR /app

# Pinned deps; the spaCy model wheel is fetched from the official release
# URL so builds are reproducible (no `spacy download` at runtime).
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY main.py .

# The model is large (~500 MB image); one worker per instance — scale
# horizontally. Concurrency is bounded by the caller (Inngest caps).
EXPOSE 8080
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8080"]
