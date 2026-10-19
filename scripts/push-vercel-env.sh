#!/usr/bin/env bash
# Copy the production-relevant variables from the local .env into the linked
# Vercel project's Production environment. Values are piped straight to the
# Vercel CLI and never printed. Usage: bash scripts/push-vercel-env.sh
set -euo pipefail

cd "$(dirname "$0")/.."
PROD_URL="${PROD_URL:-https://neuralmed-smoky.vercel.app}"

# Copied verbatim from .env.
COPY=(
  ANTHROPIC_API_KEY DATABASE_URL_ADMIN SUPABASE_SECRET_KEY SUPERADMIN_CLERK_IDS
  ELEVENLABS_API_KEY ELEVENLABS_MODEL ELEVENLABS_VOICE_ID
  ELEVENLABS_STT_WEBHOOK_SECRET ELEVENLABS_ZRM_CONFIRMED
  TWILIO_ACCOUNT_SID TWILIO_AUTH_TOKEN TWILIO_API_KEY_SID TWILIO_API_KEY_SECRET
  TWILIO_NUMBER_COUNTRY
  VOICE_RELAY_SECRET VOICE_STREAM_SECRET REDACTION_SERVICE_TOKEN
)
# Deliberately NOT copied: INNGEST_DEV (would point prod at a local dev
# server), VERCEL_OIDC_TOKEN (Vercel injects its own), STT_STUB,
# REDACTION_SERVICE_URL and VOICE_STREAM_URL (local/tunnel addresses).

value_of() {
  local line
  line=$(grep -E "^$1=" .env | tail -1) || return 1
  line=${line#*=}
  line=${line%\"}; line=${line#\"}
  line=${line%\'}; line=${line#\'}
  printf '%s' "$line"
}

put() {
  printf '%s' "$2" | npx --yes vercel@latest env add "$1" production --force >/dev/null 2>&1 \
    && echo "  set $1" || echo "  FAILED $1"
}

echo "Pushing to Vercel Production…"
for name in "${COPY[@]}"; do
  if v=$(value_of "$name") && [ -n "$v" ]; then put "$name" "$v"; else echo "  skip $name (not in .env)"; fi
done
put APP_URL "$PROD_URL"
put NEXT_PUBLIC_APP_URL "$PROD_URL"
echo "Done. Redeploy for the values to take effect."
