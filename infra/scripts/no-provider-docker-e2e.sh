#!/usr/bin/env bash
set -euo pipefail

compose_file="${COMPOSE_FILE:-infra/docker-compose.yml}"
project="${COMPOSE_PROJECT_NAME:-adforge-e2e}"
base_url="${GATEWAY_URL:-http://127.0.0.1:8080}"
campaign_id=""

cleanup() {
  docker compose -p "$project" -f "$compose_file" down -v >/dev/null 2>&1 || true
}
trap cleanup EXIT

cleanup
docker compose -p "$project" -f "$compose_file" up -d postgres redis minio

for _ in $(seq 1 60); do
  if docker compose -p "$project" -f "$compose_file" exec -T postgres pg_isready -U adforge >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

cat packages/db/migrations/0000_clumsy_hellion.sql | docker compose -p "$project" -f "$compose_file" exec -T postgres psql -U adforge -d adforge >/dev/null
cat packages/db/migrations/0001_campaign_events.sql | docker compose -p "$project" -f "$compose_file" exec -T postgres psql -U adforge -d adforge >/dev/null

docker compose -p "$project" -f "$compose_file" up -d --build gateway pipeline-workers

for _ in $(seq 1 60); do
  if curl -fsS "$base_url/health" >/dev/null 2>&1; then
    break
  fi
  sleep 2
done

curl -fsS "$base_url/health" >/dev/null

payload='{
  "product": {
    "title": "Mock Desk Lamp",
    "niche": "workspace",
    "country": "US",
    "substantiatedClaims": [{"claim": "Has three brightness modes", "evidenceNote": "Manufacturer listing."}]
  },
  "corpus": [
    {"sourceUrl":"https://example.com/1","creatorRef":"creator-1"},
    {"sourceUrl":"https://example.com/2","creatorRef":"creator-2"},
    {"sourceUrl":"https://example.com/3","creatorRef":"creator-3"},
    {"sourceUrl":"https://example.com/4","creatorRef":"creator-4"},
    {"sourceUrl":"https://example.com/5","creatorRef":"creator-5"}
  ],
  "config": {"videoProvider":"higgsfield","imageProvider":"higgsfield_soul","sttProvider":"whisper"}
}'

campaign_id="$(curl -fsS -X POST "$base_url/api/campaigns" -H 'content-type: application/json' -d "$payload" | node -e 'let data=""; process.stdin.on("data", d => data += d); process.stdin.on("end", () => console.log(JSON.parse(data).id));')"
curl -fsS -X POST "$base_url/api/campaigns/$campaign_id/launch" -H 'content-type: application/json' -d '{"launchMode":"run_mock_pipeline","corpusIds":["creator-1","creator-2","creator-3","creator-4","creator-5"]}' >/dev/null

for _ in $(seq 1 30); do
  status="$(curl -fsS "$base_url/api/campaigns/$campaign_id" | node -e 'let data=""; process.stdin.on("data", d => data += d); process.stdin.on("end", () => console.log(JSON.parse(data).status));')"
  if [ "$status" = "complete" ] || [ "$status" = "review" ]; then
    break
  fi
  sleep 2
done

events="$(curl -fsS "$base_url/api/campaigns/$campaign_id/events?once=1")"
echo "$events" | grep -q "event: campaign"
curl -fsS "$base_url/api/costs/summary" | grep -q '"providerCredits":0'

echo "no-provider docker e2e passed: $campaign_id"
