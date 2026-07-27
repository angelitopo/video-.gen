# Cost and Spend Dashboard Plumbing

This document defines the non-secret plumbing needed for a Phase 6 cost dashboard. It does not require provider credentials and should be implemented with zero live provider spend in mocked pipeline checks.

## Events

Every provider adapter or mocked provider path should emit a normalized spend event after a billable or simulated operation:

```json
{
  "event_type": "provider_spend",
  "campaign_id": "uuid-or-mock-id",
  "provider": "mock",
  "operation": "video.generate",
  "units": 0,
  "unit_type": "mock_request",
  "estimated_cost_usd": 0,
  "is_mock": true,
  "occurred_at": "2026-07-24T00:00:00Z"
}
```

For live providers, adapters should calculate `estimated_cost_usd` from configured pricing tables or provider response metadata. Secrets stay in environment variables and are never copied into spend events.

## Storage Shape

Recommended table or analytics sink fields:

- `id`
- `campaign_id`
- `provider`
- `operation`
- `units`
- `unit_type`
- `estimated_cost_usd`
- `is_mock`
- `occurred_at`
- `metadata_json`

Indexes should support dashboard queries by `occurred_at`, `campaign_id`, and `provider`.

## Dashboard Queries

Minimum dashboard cards:

- spend today
- spend this month
- spend by provider
- spend by campaign
- mock vs live event count
- failed provider requests with estimated zero spend

Minimum alert thresholds:

- daily spend warning
- daily spend hard stop
- monthly spend warning
- unexpected live spend during mocked load test

## Mocked Pipeline Requirement

The Phase 6 load test in `infra/scripts/mock-10-campaign-load.mjs` reports `provider_spend: 0`. Any future dashboard plumbing should keep that invariant for mocked runs and fail verification when mock runs emit live provider spend.
